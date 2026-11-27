import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import type { MlHttpRequest, MlHttpResponse } from "@/integrations/mercadolivre/http";
import { processMercadoLivreNotification } from "@/integrations/mercadolivre/webhook";
import { saveMarketplaceCredentials } from "@/services/marketplace-credentials";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { consumeOAuthState, createOAuthState } from "@/services/oauth-states";
import { upsertNormalizedOrder } from "@/services/orders";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const encryptionKey = randomBytes(32).toString("base64");
const testId = randomUUID();
const emailSuffix = `@ml-${testId}.example.test`;

function jsonResponse(status: number, body: unknown): MlHttpResponse {
  const text = JSON.stringify(body);
  return {
    status,
    headers: { get: () => null },
    text: async () => text,
    json: async () => body,
  };
}

async function seedUser() {
  const ownerId = randomUUID();
  const sessionId = randomUUID();
  await getDb().$client.query(
    `INSERT INTO users (id, name, email, password_hash)
     VALUES ($1, 'Vendedor ML', $2, 'hash')`,
    [ownerId, `${ownerId}${emailSuffix}`],
  );
  await getDb().$client.query(
    `INSERT INTO sessions (id, owner_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '1 day')`,
    [sessionId, ownerId, randomBytes(16).toString("hex")],
  );
  return { ownerId, sessionId };
}

describe.skipIf(!databaseUrl)("Mercado Livre DB-backed flows", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey);
    vi.stubEnv("APP_URL", "https://app.example.test");
    vi.stubEnv("ML_APP_ID", "app-123");
    vi.stubEnv("ML_CLIENT_SECRET", "secret-xyz");
  });

  afterEach(async () => {
    await getDb().$client.query(
      `DELETE FROM order_items WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM orders WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM sync_logs WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM oauth_states WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM marketplace_credentials WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM stores WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM sessions WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(`DELETE FROM users WHERE email LIKE $1`, ["%" + emailSuffix]);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("consumes OAuth state once and rejects replay/cross-owner", async () => {
    const owner = await seedUser();
    const other = await seedUser();
    const created = await createOAuthState({
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
      channel: "mercado_livre",
    });

    const first = await consumeOAuthState({
      state: created.state,
      channel: "mercado_livre",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(first?.state).toBe(created.state);

    const replay = await consumeOAuthState({
      state: created.state,
      channel: "mercado_livre",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(replay).toBeNull();

    const foreign = await createOAuthState({
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
      channel: "mercado_livre",
    });
    const crossOwner = await consumeOAuthState({
      state: foreign.state,
      channel: "mercado_livre",
      ownerId: other.ownerId,
      sessionId: other.sessionId,
    });
    expect(crossOwner).toBeNull();
  });

  it("serializes refresh token rotation with DB lock under concurrency", async () => {
    const { ownerId } = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'mercado_livre', 'Loja', '99', 'connected')`,
      [storeId, ownerId],
    );

    await saveMarketplaceCredentials({
      storeId,
      ownerId,
      accessToken: "old-access",
      refreshToken: "refresh-shared",
      expiresAt: new Date(Date.now() - 1000),
      scopes: ["read"],
      extras: { applicationId: "app-123" },
    });

    let refreshCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/oauth/token")) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 80));
        return new Response(
          JSON.stringify({
            access_token: `access-${refreshCalls}`,
            refresh_token: `rotated-${refreshCalls}`,
            expires_in: 3600,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ message: "unexpected" }), { status: 500 });
    });

    const [a, b] = await Promise.all([
      ensureFreshMarketplaceCredentials({ ownerId, storeId, channel: "mercado_livre" }),
      ensureFreshMarketplaceCredentials({ ownerId, storeId, channel: "mercado_livre" }),
    ]);

    fetchMock.mockRestore();

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(refreshCalls).toBe(1);

    const loaded = await ensureFreshMarketplaceCredentials({
      ownerId,
      storeId,
      channel: "mercado_livre",
    });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.credentials.accessToken).toBe("access-1");
      expect(loaded.credentials.refreshToken).toBe("rotated-1");
    }
  });

  it("upserts orders idempotently by store + external id preserving metadata", async () => {
    const { ownerId } = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'mercado_livre', 'Loja', '99', 'connected')`,
      [storeId, ownerId],
    );

    const order = {
      externalOrderId: "555",
      channel: "mercado_livre" as const,
      providerStatus: "paid",
      providerCreatedAt: "2026-03-01T10:00:00.000Z",
      providerUpdatedAt: "2026-03-01T11:00:00.000Z",
      lines: [
        {
          externalLineId: "line-1",
          externalItemId: "MLB1",
          quantity: 1,
          unitPriceCents: 1000,
        },
      ],
      totalAmountCents: 1000,
      freightCents: 200,
      marketplaceFeeCents: 100,
      metadata: { shipmentIds: ["ship-1"], keep: "yes" },
    };

    const first = await upsertNormalizedOrder({ ownerId, storeId, order });
    const second = await upsertNormalizedOrder({
      ownerId,
      storeId,
      order: {
        ...order,
        providerStatus: "shipped",
        metadata: { shipmentIds: ["ship-1", "ship-2"], keep: "yes" },
      },
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.orderId).toBe(first.orderId);

    const rows = await getDb().$client.query(
      `SELECT status, metadata, freight_cents, provider_created_at IS NOT NULL AS has_provider_created
       FROM orders WHERE id = $1`,
      [first.orderId],
    );
    expect(rows.rows[0].status).toBe("shipped");
    expect(rows.rows[0].freight_cents).toBe(200);
    expect(rows.rows[0].has_provider_created).toBe(true);
    expect(rows.rows[0].metadata.shipmentIds).toEqual(["ship-1", "ship-2"]);

    const items = await getDb().$client.query(
      `SELECT count(*)::int AS count FROM order_items WHERE order_id = $1`,
      [first.orderId],
    );
    expect(items.rows[0].count).toBe(1);
  });

  it("webhook validates notification, fetches canonical order and upserts", async () => {
    const { ownerId } = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'mercado_livre', 'Loja', '99', 'connected')`,
      [storeId, ownerId],
    );
    await saveMarketplaceCredentials({
      storeId,
      ownerId,
      accessToken: "access-live",
      refreshToken: "refresh-live",
      expiresAt: new Date(Date.now() + 60 * 60_000),
      extras: { applicationId: "app-123" },
    });

    const transport = async (request: MlHttpRequest) => {
      expect(request.url).toContain("/orders/555");
      expect(request.headers?.Authorization).toBe("Bearer access-live");
      return jsonResponse(200, {
        id: 555,
        status: "paid",
        date_created: "2026-03-01T10:00:00.000Z",
        total_amount: 80,
        seller: { id: 99 },
        shipping: { id: 12 },
        order_items: [
          { id: "l1", quantity: 1, unit_price: 80, item: { id: "MLB9", title: "X" } },
        ],
      });
    };

    const result = await processMercadoLivreNotification(
      {
        topic: "orders_v2",
        resource: "/orders/555",
        user_id: 99,
        application_id: "app-123",
      },
      { transport },
    );

    if (!result.ok) {
      expect.fail(`${result.code}: ${result.message}`);
    }
    expect(result.created).toBe(true);

    const badResource = await processMercadoLivreNotification(
      {
        topic: "orders_v2",
        resource: "https://evil.test/orders/1",
        user_id: 99,
        application_id: "app-123",
      },
      { transport },
    );
    expect(badResource).toMatchObject({ ok: false, code: "ML_RECURSO_INVALIDO" });
  });
});

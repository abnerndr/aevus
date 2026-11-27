import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { normalizeShopeeOrder } from "@/integrations/shopee/normalize-order";
import { saveMarketplaceCredentials } from "@/services/marketplace-credentials";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { consumeOAuthState, createOAuthState } from "@/services/oauth-states";
import { upsertNormalizedOrder } from "@/services/orders";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const encryptionKey = randomBytes(32).toString("base64");
const testId = randomUUID();
const emailSuffix = `@shopee-${testId}.example.test`;

async function seedUser() {
  const ownerId = randomUUID();
  const sessionId = randomUUID();
  await getDb().$client.query(
    `INSERT INTO users (id, name, email, password_hash)
     VALUES ($1, 'Vendedor Shopee', $2, 'hash')`,
    [ownerId, `${ownerId}${emailSuffix}`],
  );
  await getDb().$client.query(
    `INSERT INTO sessions (id, owner_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '1 day')`,
    [sessionId, ownerId, randomBytes(16).toString("hex")],
  );
  return { ownerId, sessionId };
}

describe.skipIf(!databaseUrl)("Shopee DB-backed flows", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey);
    vi.stubEnv("APP_URL", "https://app.example.test");
    vi.stubEnv("SHOPEE_PARTNER_ID", "12345");
    vi.stubEnv("SHOPEE_PARTNER_KEY", "test_partner_key_xyz");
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
      channel: "shopee",
    });

    const first = await consumeOAuthState({
      state: created.state,
      channel: "shopee",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(first?.id).toBe(created.id);

    const replay = await consumeOAuthState({
      state: created.state,
      channel: "shopee",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(replay).toBeNull();

    const otherState = await createOAuthState({
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
      channel: "shopee",
    });
    const cross = await consumeOAuthState({
      state: otherState.state,
      channel: "shopee",
      ownerId: other.ownerId,
      sessionId: other.sessionId,
    });
    expect(cross).toBeNull();
  });

  it("refreshes rotating tokens under row lock with shopId extras", async () => {
    const { ownerId } = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'shopee', 'Loja', '67890', 'connected')`,
      [storeId, ownerId],
    );

    await saveMarketplaceCredentials({
      storeId,
      ownerId,
      accessToken: "access-old",
      refreshToken: "refresh-old",
      expiresAt: new Date(Date.now() - 1000),
      scopes: ["seller"],
      extras: { shopId: "67890" },
    });

    let refreshCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v2/auth/access_token/get")) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 80));
        return new Response(
          JSON.stringify({
            error: "",
            access_token: `access-${refreshCalls}`,
            refresh_token: `rotated-${refreshCalls}`,
            expire_in: 7200,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "unexpected", message: url }), {
        status: 500,
      });
    });

    const [a, b] = await Promise.all([
      ensureFreshMarketplaceCredentials({ ownerId, storeId, channel: "shopee" }),
      ensureFreshMarketplaceCredentials({ ownerId, storeId, channel: "shopee" }),
    ]);

    fetchMock.mockRestore();

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(refreshCalls).toBe(1);

    const loaded = await ensureFreshMarketplaceCredentials({
      ownerId,
      storeId,
      channel: "shopee",
    });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.credentials.accessToken).toBe("access-1");
      expect(loaded.credentials.refreshToken).toBe("rotated-1");
      expect(loaded.credentials.extras.shopId).toBe("67890");
    }
  });

  it("upserts normalized Shopee orders idempotently with ownership", async () => {
    const owner = await seedUser();
    const other = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'shopee', 'Loja', '67890', 'connected')`,
      [storeId, owner.ownerId],
    );

    const normalized = normalizeShopeeOrder({
      order_sn: "SN-OWNER-1",
      order_status: "READY_TO_SHIP",
      create_time: 1700000000,
      update_time: 1700000500,
      total_amount: 50,
      seller_discount: 2,
      buyer_paid_shipping_fee: 8,
      invoice_data: { status: "INVOICE_PENDING" },
      item_list: [
        {
          item_id: 99,
          model_id: 1,
          item_name: "Item",
          model_quantity_purchased: 2,
          model_discounted_price: 25,
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;

    const first = await upsertNormalizedOrder({
      ownerId: owner.ownerId,
      storeId,
      order: normalized,
    });
    expect(first.created).toBe(true);

    const second = await upsertNormalizedOrder({
      ownerId: owner.ownerId,
      storeId,
      order: {
        ...normalized,
        providerStatus: "SHIPPED",
        discountCents: 300,
      },
    });
    expect(second.created).toBe(false);
    expect(second.orderId).toBe(first.orderId);

    const rows = await getDb().$client.query(
      `SELECT status, discount_cents, freight_cents, metadata, owner_id
       FROM orders WHERE id = $1`,
      [first.orderId],
    );
    expect(rows.rows[0].owner_id).toBe(owner.ownerId);
    expect(rows.rows[0].status).toBe("SHIPPED");
    expect(Number(rows.rows[0].discount_cents)).toBe(300);
    expect(Number(rows.rows[0].freight_cents)).toBe(800);
    expect(rows.rows[0].metadata).toMatchObject({
      orderSn: "SN-OWNER-1",
      invoiceData: { status: "INVOICE_PENDING" },
    });

    const foreign = await getDb().$client.query(
      `SELECT id FROM orders WHERE owner_id = $1`,
      [other.ownerId],
    );
    expect(foreign.rows).toHaveLength(0);
  });
});

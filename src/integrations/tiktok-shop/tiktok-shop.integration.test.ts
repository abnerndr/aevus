import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { normalizeTikTokOrder } from "@/integrations/tiktok-shop/normalize-order";
import { saveMarketplaceCredentials } from "@/services/marketplace-credentials";
import { ensureFreshMarketplaceCredentials } from "@/services/marketplace-token";
import { consumeOAuthState, createOAuthState } from "@/services/oauth-states";
import { upsertNormalizedOrder } from "@/services/orders";
import { upsertProductListing } from "@/services/product-listings";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const encryptionKey = randomBytes(32).toString("base64");
const testId = randomUUID();
const emailSuffix = `@tiktok-${testId}.example.test`;

async function seedUser() {
  const ownerId = randomUUID();
  const sessionId = randomUUID();
  await getDb().$client.query(
    `INSERT INTO users (id, name, email, password_hash)
     VALUES ($1, 'Vendedor TikTok', $2, 'hash')`,
    [ownerId, `${ownerId}${emailSuffix}`],
  );
  await getDb().$client.query(
    `INSERT INTO sessions (id, owner_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + interval '1 day')`,
    [sessionId, ownerId, randomBytes(16).toString("hex")],
  );
  return { ownerId, sessionId };
}

describe.skipIf(!databaseUrl)("TikTok Shop DB-backed flows", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey);
    vi.stubEnv("APP_URL", "https://app.example.test");
    vi.stubEnv("TIKTOK_SHOP_APP_KEY", "appkey123");
    vi.stubEnv("TIKTOK_SHOP_APP_SECRET", "test_app_secret_xyz");
    vi.stubEnv("TIKTOK_SHOP_SERVICE_ID", "service-1");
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
      `DELETE FROM product_listings WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      `DELETE FROM products WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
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
      channel: "tiktok_shop",
    });

    const first = await consumeOAuthState({
      state: created.state,
      channel: "tiktok_shop",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(first?.id).toBe(created.id);

    const replay = await consumeOAuthState({
      state: created.state,
      channel: "tiktok_shop",
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
    });
    expect(replay).toBeNull();

    const otherState = await createOAuthState({
      ownerId: owner.ownerId,
      sessionId: owner.sessionId,
      channel: "tiktok_shop",
    });
    const cross = await consumeOAuthState({
      state: otherState.state,
      channel: "tiktok_shop",
      ownerId: other.ownerId,
      sessionId: other.sessionId,
    });
    expect(cross).toBeNull();
  });

  it("refreshes rotating tokens under row lock with shopCipher extras", async () => {
    const { ownerId } = await seedUser();
    const storeId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'tiktok_shop', 'Loja', '9007199254740993', 'connected')`,
      [storeId, ownerId],
    );

    await saveMarketplaceCredentials({
      storeId,
      ownerId,
      accessToken: "access-old",
      refreshToken: "refresh-old",
      expiresAt: new Date(Date.now() - 1000),
      scopes: ["seller"],
      extras: { shopCipher: "ROW_cipher", shopId: "9007199254740993" },
    });

    let refreshCalls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/v2/token/refresh")) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 80));
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              access_token: `access-${refreshCalls}`,
              refresh_token: `rotated-${refreshCalls}`,
              access_token_expire_in: 7200,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ code: 1, message: url }), { status: 500 });
    });

    const [a, b] = await Promise.all([
      ensureFreshMarketplaceCredentials({
        ownerId,
        storeId,
        channel: "tiktok_shop",
      }),
      ensureFreshMarketplaceCredentials({
        ownerId,
        storeId,
        channel: "tiktok_shop",
      }),
    ]);

    fetchMock.mockRestore();

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(refreshCalls).toBe(1);

    const loaded = await ensureFreshMarketplaceCredentials({
      ownerId,
      storeId,
      channel: "tiktok_shop",
    });
    expect(loaded.ok).toBe(true);
    if (loaded.ok) {
      expect(loaded.credentials.accessToken).toBe("access-1");
      expect(loaded.credentials.refreshToken).toBe("rotated-1");
      expect(loaded.credentials.extras.shopCipher).toBe("ROW_cipher");
    }
  });

  it("upserts normalized TikTok orders idempotently and persists listing idempotency_key", async () => {
    const owner = await seedUser();
    const storeId = randomUUID();
    const productId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'tiktok_shop', 'Loja', '9007199254740993', 'connected')`,
      [storeId, owner.ownerId],
    );
    await getDb().$client.query(
      `INSERT INTO products (id, owner_id, sku, title, cost_price_cents, base_price_cents, stock, images)
       VALUES ($1, $2, 'SKU-T', 'Produto T', 100, 200, 1, ARRAY[]::text[])`,
      [productId, owner.ownerId],
    );

    const listing = await upsertProductListing({
      ownerId: owner.ownerId,
      productId,
      storeId,
      listingType: "tiktok_shop",
      categoryId: "600001",
      salePriceCents: 200,
      externalItemId: null,
      syncStatus: "error",
      publicationMetadata: {
        idempotencyKey: "idem-persist-1",
      },
    });
    expect(listing.publicationMetadata.idempotencyKey).toBe("idem-persist-1");

    const again = await upsertProductListing({
      ownerId: owner.ownerId,
      productId,
      storeId,
      listingType: "tiktok_shop",
      categoryId: "600001",
      salePriceCents: 200,
      externalItemId: "9007199254741001",
      syncStatus: "synced",
      publicationMetadata: {
        idempotencyKey: "idem-persist-1",
        externalSkuId: "9007199254741002",
        warehouseId: "wh-1",
      },
    });
    expect(again.id).toBe(listing.id);
    expect(again.externalItemId).toBe("9007199254741001");
    expect(again.publicationMetadata.idempotencyKey).toBe("idem-persist-1");

    const normalized = normalizeTikTokOrder({
      id: "9007199254743001",
      status: "AWAITING_SHIPMENT",
      create_time: 1700000000,
      update_time: 1700000500,
      payment: {
        total_amount: "50.00",
        seller_discount: "2.00",
        shipping_fee: "8.00",
      },
      packages: [{ id: "pkg-1" }],
      line_items: [
        {
          id: "line-1",
          product_id: "prod-1",
          sku_id: "sku-1",
          product_name: "Item",
          quantity: 2,
          sale_price: "25.00",
        },
      ],
    });
    expect("error" in normalized).toBe(false);
    if ("error" in normalized) return;

    const first = await upsertNormalizedOrder({
      ownerId: owner.ownerId,
      storeId,
      order: {
        ...normalized,
        metadata: { ...normalized.metadata, shopCipher: "ROW_cipher" },
      },
    });
    expect(first.created).toBe(true);

    const second = await upsertNormalizedOrder({
      ownerId: owner.ownerId,
      storeId,
      order: {
        ...normalized,
        providerStatus: "IN_TRANSIT",
        discountCents: 300,
        metadata: { ...normalized.metadata, shopCipher: "ROW_cipher" },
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
    expect(rows.rows[0].status).toBe("IN_TRANSIT");
    expect(Number(rows.rows[0].discount_cents)).toBe(300);
    expect(Number(rows.rows[0].freight_cents)).toBe(800);
    expect(rows.rows[0].metadata).toMatchObject({
      orderIds: ["9007199254743001"],
      packageIds: ["pkg-1"],
      shopCipher: "ROW_cipher",
    });
  });
});

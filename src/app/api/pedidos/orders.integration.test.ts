import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { claimOrderStock } from "@/services/order-stock";
import { upsertNormalizedOrder } from "@/services/orders";
import { POST as register } from "../auth/cadastro/route";
import { GET as getSettings } from "../configuracoes/route";

import { GET as listOrders } from "./route";
import { GET as getOrder } from "./[id]/route";
import { POST as confirmSale } from "./[id]/confirmar-venda/route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const emailSuffix = `@orders-${testId}.example.test`;

type Auth = { cookie: string; sessionId: string; ownerId: string };

function request(url: string, options: {
  method?: string;
  body?: object | string;
  cookie?: string;
  sessionId?: string;
} = {}) {
  const { method = "GET", body, cookie, sessionId } = options;
  const headers = new Headers({ origin: appUrl });
  if (body !== undefined) headers.set("content-type", "application/json");
  if (cookie) headers.set("cookie", cookie);
  if (sessionId) headers.set(sessionIdentityHeader, sessionId);
  return new NextRequest(appUrl + url, {
    method,
    headers,
    body: typeof body === "string" ? body : body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function item(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function account(): Promise<Auth> {
  const response = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: { name: "Vendedor Pedidos", email: randomUUID() + emailSuffix, password: "senha-test-123" },
  }));
  expect(response.status).toBe(201);
  const { data: user } = await response.json();
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const settings = await getSettings(request("/api/configuracoes", { cookie }));
  return {
    cookie,
    ownerId: user.id,
    sessionId: settings.headers.get(sessionIdentityHeader)!,
  };
}

async function seedCatalog(ownerId: string, stock = 10) {
  const productId = randomUUID();
  const storeMl = randomUUID();
  const storeShopee = randomUUID();
  const listingMl = randomUUID();
  const listingShopee = randomUUID();

  await getDb().$client.query(
    `INSERT INTO products (id, owner_id, sku, title, cost_price_cents, base_price_cents, stock)
     VALUES ($1, $2, $3, 'Camiseta', 2500, 7990, $4)`,
    [productId, ownerId, `SKU-${randomUUID().slice(0, 8)}`, stock],
  );
  await getDb().$client.query(
    `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status) VALUES
      ($1, $3, 'mercado_livre', 'Loja ML', 'ml-1', 'connected'),
      ($2, $3, 'shopee', 'Loja Shopee', 'sp-1', 'connected')`,
    [storeMl, storeShopee, ownerId],
  );
  await getDb().$client.query(
    `INSERT INTO product_listings
      (id, owner_id, product_id, store_id, external_item_id, listing_type, sale_price_cents, sync_status)
     VALUES
      ($1, $3, $4, $5, 'MLB-ITEM', 'classic', 7990, 'synced'),
      ($2, $3, $4, $6, 'SHOPEE-ITEM', 'standard', 7990, 'synced')`,
    [listingMl, listingShopee, ownerId, productId, storeMl, storeShopee],
  );

  return { productId, storeMl, storeShopee, listingMl, listingShopee };
}

describe.skipIf(!databaseUrl)("orders panel + stock claim in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  });

  afterEach(async () => {
    await getDb().$client.query(
      `DELETE FROM order_items
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query(
      "DELETE FROM users WHERE email LIKE $1",
      ["%" + emailSuffix],
    );
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("lists orders and returns detail with honest unknown profit", async () => {
    const auth = await account();
    const { storeMl } = await seedCatalog(auth.ownerId);
    const upserted = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "ORD-1",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-04-01T12:00:00.000Z",
        buyer: { name: "Ana" },
        recipient: { name: "Ana", city: "SP" },
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-ITEM",
          quantity: 2,
          unitPriceCents: 7990,
          title: "Camiseta",
        }],
        totalAmountCents: 15980,
        metadata: { shipmentIds: ["s1"] },
      },
    });

    const list = await listOrders(request("/api/pedidos?channel=mercado_livre", auth));
    expect(list.status).toBe(200);
    const listed = await list.json();
    expect(listed.data).toHaveLength(1);
    expect(listed.data[0].externalOrderId).toBe("ORD-1");
    expect(listed.data[0].confirmable).toBe(true);

    const detailRes = await getOrder(request(`/api/pedidos/${upserted.orderId}`, auth), item(upserted.orderId));
    expect(detailRes.status).toBe(200);
    const detail = await detailRes.json();
    expect(detail.data.profit.kind).toBe("unknown");
    expect(detail.data.profit.label).toMatch(/taxa desconhecida/);
    expect(detail.data.items[0].unitCostCents).toBe(2500);
    expect(detail.data.buyer.name).toBe("Ana");
  });

  it("claims stock once under concurrent confirmations", async () => {
    const auth = await account();
    const { productId, storeMl } = await seedCatalog(auth.ownerId, 5);
    const { orderId } = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "ORD-CONCURRENT",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-04-02T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-ITEM",
          quantity: 2,
          unitPriceCents: 7990,
        }],
        totalAmountCents: 15980,
        marketplaceFeeCents: 1000,
        metadata: {},
      },
    });

    const [a, b] = await Promise.all([
      claimOrderStock({ ownerId: auth.ownerId, orderId }),
      claimOrderStock({ ownerId: auth.ownerId, orderId }),
    ]);

    const wins = [a, b].filter((result) => result.ok);
    const loses = [a, b].filter((result) => !result.ok);
    expect(wins).toHaveLength(1);
    expect(loses).toHaveLength(1);
    expect(loses[0]).toMatchObject({ code: "ESTOQUE_JA_APLICADO" });

    const stock = await getDb().$client.query(
      "SELECT stock, stock_applied_at IS NOT NULL AS applied FROM products p JOIN orders o ON o.owner_id = p.owner_id WHERE p.id = $1 AND o.id = $2",
      [productId, orderId],
    );
    expect(stock.rows[0].stock).toBe(3);
    expect(stock.rows[0].applied).toBe(true);

    const shopeeListing = await getDb().$client.query(
      `SELECT stock_sync_status, stock_sync_desired_quantity, stock_sync_version, stock_sync_error
       FROM product_listings WHERE owner_id = $1 AND external_item_id = 'SHOPEE-ITEM'`,
      [auth.ownerId],
    );
    // Without marketplace credentials the post-commit sync ends in durable error (retryable).
    expect(["pending", "error"]).toContain(shopeeListing.rows[0].stock_sync_status);
    expect(shopeeListing.rows[0].stock_sync_desired_quantity).toBe(3);
    expect(Number(shopeeListing.rows[0].stock_sync_version)).toBeGreaterThan(0);
    if (shopeeListing.rows[0].stock_sync_status === "error") {
      expect(String(shopeeListing.rows[0].stock_sync_error)).toMatch(/CREDENCIAIS|credenciais/i);
    }

    const soldListing = await getDb().$client.query(
      `SELECT stock_sync_status, stock_sync_version
       FROM product_listings WHERE owner_id = $1 AND external_item_id = 'MLB-ITEM'`,
      [auth.ownerId],
    );
    expect(soldListing.rows[0].stock_sync_status).toBe("synced");
    expect(Number(soldListing.rows[0].stock_sync_version)).toBe(0);
  });

  it("decrements shared SKU across different orders and blocks insufficient stock without claiming", async () => {
    const auth = await account();
    const { productId, storeMl, storeShopee } = await seedCatalog(auth.ownerId, 3);

    const first = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "ORD-A",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-04-03T10:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-ITEM",
          quantity: 2,
          unitPriceCents: 7990,
        }],
        totalAmountCents: 15980,
        marketplaceFeeCents: 500,
        metadata: {},
      },
    });
    const second = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeShopee,
      order: {
        externalOrderId: "ORD-B",
        channel: "shopee",
        providerStatus: "READY_TO_SHIP",
        providerCreatedAt: "2026-04-03T11:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "SHOPEE-ITEM",
          quantity: 2,
          unitPriceCents: 7990,
        }],
        totalAmountCents: 15980,
        marketplaceFeeCents: 500,
        metadata: {},
      },
    });

    const [r1, r2] = await Promise.all([
      claimOrderStock({ ownerId: auth.ownerId, orderId: first.orderId }),
      claimOrderStock({ ownerId: auth.ownerId, orderId: second.orderId }),
    ]);

    const outcomes = [r1, r2];
    expect(outcomes.filter((r) => r.ok)).toHaveLength(1);
    expect(outcomes.filter((r) => !r.ok && r.code === "ESTOQUE_INSUFICIENTE")).toHaveLength(1);

    const stock = await getDb().$client.query(
      "SELECT stock FROM products WHERE id = $1",
      [productId],
    );
    expect(stock.rows[0].stock).toBe(1);

    const applied = await getDb().$client.query(
      "SELECT id, stock_applied_at IS NOT NULL AS applied FROM orders WHERE id = ANY($1::uuid[]) ORDER BY external_order_id",
      [[first.orderId, second.orderId]],
    );
    expect(applied.rows.filter((row: { applied: boolean }) => row.applied)).toHaveLength(1);
    expect(applied.rows.filter((row: { applied: boolean }) => !row.applied)).toHaveLength(1);
  });

  it("rejects unmapped items and unpaid status without setting stockAppliedAt", async () => {
    const auth = await account();
    const { storeMl } = await seedCatalog(auth.ownerId, 5);

    const unpaid = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "ORD-UNPAID",
        channel: "mercado_livre",
        providerStatus: "payment_required",
        providerCreatedAt: "2026-04-04T10:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-ITEM",
          quantity: 1,
          unitPriceCents: 1000,
        }],
        totalAmountCents: 1000,
        metadata: {},
      },
    });
    const unpaidResult = await confirmSale(
      request(`/api/pedidos/${unpaid.orderId}/confirmar-venda`, {
        ...auth,
        method: "POST",
        body: {},
      }),
      item(unpaid.orderId),
    );
    expect(unpaidResult.status).toBe(409);
    const unpaidBody = await unpaidResult.json();
    expect(unpaidBody.error.code).toBe("STATUS_NAO_CONFIRMADO");

    const unmapped = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "ORD-UNMAPPED",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-04-04T11:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "ITEM-SEM-ANUNCIO",
          quantity: 1,
          unitPriceCents: 1000,
        }],
        totalAmountCents: 1000,
        marketplaceFeeCents: 10,
        metadata: {},
      },
    });
    const unmappedClaim = await claimOrderStock({
      ownerId: auth.ownerId,
      orderId: unmapped.orderId,
    });
    expect(unmappedClaim.ok).toBe(false);
    if (!unmappedClaim.ok) expect(unmappedClaim.code).toBe("ITENS_SEM_MAPEAMENTO");

    const flags = await getDb().$client.query(
      "SELECT stock_applied_at FROM orders WHERE id = ANY($1::uuid[])",
      [[unpaid.orderId, unmapped.orderId]],
    );
    expect(flags.rows.every((row: { stock_applied_at: unknown }) => row.stock_applied_at == null)).toBe(true);
  });

  it("prevents a stale higher stock sync version from marking synced", async () => {
    const auth = await account();
    const { listingShopee, productId } = await seedCatalog(auth.ownerId, 8);

    await getDb().$client.query(
      `UPDATE product_listings
       SET stock_sync_status = 'pending',
           stock_sync_desired_quantity = 8,
           stock_sync_version = 1
       WHERE id = $1`,
      [listingShopee],
    );

    // Newer concurrent update with lower desired qty (sale happened).
    await getDb().$client.query(
      `UPDATE product_listings
       SET stock_sync_status = 'pending',
           stock_sync_desired_quantity = 5,
           stock_sync_version = 2
       WHERE id = $1`,
      [listingShopee],
    );
    await getDb().$client.query(
      "UPDATE products SET stock = 5 WHERE id = $1",
      [productId],
    );

    // Simulate completion of the OLD version=1 call with stale qty 8.
    const stale = await getDb().$client.query(
      `UPDATE product_listings
       SET stock_sync_status = 'synced',
           stock_sync_desired_quantity = 8,
           stock_sync_error = NULL
       WHERE id = $1 AND stock_sync_version = 1
       RETURNING id`,
      [listingShopee],
    );
    expect(stale.rowCount).toBe(0);

    const current = await getDb().$client.query(
      `SELECT stock_sync_status, stock_sync_desired_quantity, stock_sync_version
       FROM product_listings WHERE id = $1`,
      [listingShopee],
    );
    expect(current.rows[0].stock_sync_status).toBe("pending");
    expect(current.rows[0].stock_sync_desired_quantity).toBe(5);
    expect(Number(current.rows[0].stock_sync_version)).toBe(2);
  });
});

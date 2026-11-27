import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { upsertNormalizedOrder } from "@/services/orders";
import { POST as register } from "../auth/cadastro/route";
import { GET as getSettings } from "../configuracoes/route";
import { GET as listOrders } from "../pedidos/route";

import { GET as getDashboard } from "./route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const emailSuffix = `@dashboard-${testId}.example.test`;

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

async function account(name = "Vendedor Dashboard"): Promise<Auth> {
  const response = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: { name, email: randomUUID() + emailSuffix, password: "senha-test-123" },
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

async function seedStores(ownerId: string) {
  const productId = randomUUID();
  const storeMl = randomUUID();
  const storeShopee = randomUUID();
  const storeTiktok = randomUUID();

  await getDb().$client.query(
    `INSERT INTO products (id, owner_id, sku, title, cost_price_cents, base_price_cents, stock)
     VALUES ($1, $2, $3, 'Camiseta', 2500, 7990, 3)`,
    [productId, ownerId, `SKU-${randomUUID().slice(0, 8)}`],
  );
  await getDb().$client.query(
    `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status) VALUES
      ($1, $4, 'mercado_livre', 'Loja ML', 'ml-dash', 'connected'),
      ($2, $4, 'shopee', 'Loja Shopee', 'sp-dash', 'connected'),
      ($3, $4, 'tiktok_shop', 'Loja TT', 'tt-dash', 'connected')`,
    [storeMl, storeShopee, storeTiktok, ownerId],
  );
  await getDb().$client.query(
    `INSERT INTO product_listings
      (id, owner_id, product_id, store_id, external_item_id, listing_type, sale_price_cents, sync_status)
     VALUES
      ($1, $4, $5, $6, 'MLB-DASH', 'classic', 7990, 'synced'),
      ($2, $4, $5, $7, 'SHOPEE-DASH', 'standard', 7990, 'synced'),
      ($3, $4, $5, $8, 'TT-DASH', 'standard', 7990, 'synced')`,
    [randomUUID(), randomUUID(), randomUUID(), ownerId, productId, storeMl, storeShopee, storeTiktok],
  );

  return { productId, storeMl, storeShopee, storeTiktok };
}

describe.skipIf(!databaseUrl)("dashboard aggregates in PostgreSQL", () => {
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

  it("hand-calculates multi-channel revenue matching pedidos totals and isolates owners", async () => {
    const auth = await account();
    const other = await account("Outro Dono");
    const { storeMl, storeShopee, storeTiktok } = await seedStores(auth.ownerId);
    const otherStores = await seedStores(other.ownerId);

    const now = new Date("2026-11-27T15:00:00.000Z");
    vi.setSystemTime(now);

    await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "D-ML-1",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-11-20T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-DASH",
          quantity: 2,
          unitPriceCents: 5000,
          title: "Camiseta",
        }],
        totalAmountCents: 10000,
        marketplaceFeeCents: 1200,
        metadata: {},
      },
    });
    await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeShopee,
      order: {
        externalOrderId: "D-SP-1",
        channel: "shopee",
        providerStatus: "READY_TO_SHIP",
        providerCreatedAt: "2026-11-21T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "SHOPEE-DASH",
          quantity: 1,
          unitPriceCents: 20000,
        }],
        totalAmountCents: 20000,
        marketplaceFeeCents: 2500,
        metadata: {},
      },
    });
    await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeTiktok,
      order: {
        externalOrderId: "D-TT-1",
        channel: "tiktok_shop",
        providerStatus: "AWAITING_SHIPMENT",
        providerCreatedAt: "2026-11-22T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "TT-DASH",
          quantity: 1,
          unitPriceCents: 5000,
        }],
        totalAmountCents: 5000,
        // omit marketplaceFeeCents → stored as null (unknown fee)
        metadata: {},
      },
    });
    // cancelled + unpaid + outside period + other owner must not inflate
    await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "D-ML-CANCEL",
        channel: "mercado_livre",
        providerStatus: "cancelled",
        providerCreatedAt: "2026-11-23T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-DASH",
          quantity: 1,
          unitPriceCents: 90000,
        }],
        totalAmountCents: 90000,
        marketplaceFeeCents: 10,
        metadata: {},
      },
    });
    await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "D-ML-OLD",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-01-01T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-DASH",
          quantity: 1,
          unitPriceCents: 70000,
        }],
        totalAmountCents: 70000,
        marketplaceFeeCents: 10,
        metadata: {},
      },
    });
    await upsertNormalizedOrder({
      ownerId: other.ownerId,
      storeId: otherStores.storeMl,
      order: {
        externalOrderId: "OTHER-1",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-11-20T12:00:00.000Z",
        lines: [{
          externalLineId: "l1",
          externalItemId: "MLB-DASH",
          quantity: 1,
          unitPriceCents: 50000,
        }],
        totalAmountCents: 50000,
        marketplaceFeeCents: 100,
        metadata: {},
      },
    });

    const dash = await getDashboard(request("/api/dashboard?period=30", auth));
    expect(dash.status).toBe(200);
    const body = await dash.json();
    expect(body.data.grossRevenueCents).toBe(35000);
    expect(body.data.eligibleOrderCount).toBe(3);
    expect(body.data.feesByChannel).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: "mercado_livre", feeCents: 1200 }),
        expect.objectContaining({ channel: "shopee", feeCents: 2500 }),
        expect.objectContaining({
          channel: "tiktok_shop",
          feeCents: 0,
          unknownFeeOrderCount: 1,
        }),
      ]),
    );
    // costs: ML 2*2500=5000 → profit 10000-1200-5000=3800; SP 2500 → 20000-2500-2500=15000; TT fee unknown
    expect(body.data.estimatedProfit).toMatchObject({
      kind: "partial",
      profitCents: 18800,
      coveredOrderCount: 2,
      incompleteOrderCount: 1,
    });
    expect(body.data.pendingInvoices.awaitingAuthorizationCount).toBe(3);
    expect(body.data.lowStock.threshold).toBe(5);
    expect(body.data.lowStock.products.some((p: { stock: number }) => p.stock === 3)).toBe(true);

    const listed = await listOrders(request("/api/pedidos", auth));
    const pedidos = await listed.json();
    const eligibleListed = pedidos.data.filter((row: { status: string; totalAmountCents: number }) =>
      ["paid", "READY_TO_SHIP", "AWAITING_SHIPMENT"].includes(row.status)
      && row.totalAmountCents !== 70000
      && row.totalAmountCents !== 90000,
    );
    const listedSum = eligibleListed.reduce(
      (sum: number, row: { totalAmountCents: number }) => sum + row.totalAmountCents,
      0,
    );
    expect(listedSum).toBe(body.data.grossRevenueCents);

    const otherDash = await getDashboard(request("/api/dashboard?period=30", other));
    const otherBody = await otherDash.json();
    expect(otherBody.data.grossRevenueCents).toBe(50000);

    vi.useRealTimers();
  });

  it("does not inflate revenue when duplicate invoice attempts exist for one order", async () => {
    const auth = await account();
    const { storeMl, productId } = await seedStores(auth.ownerId);
    void productId;
    vi.setSystemTime(new Date("2026-11-27T15:00:00.000Z"));

    const { orderId } = await upsertNormalizedOrder({
      ownerId: auth.ownerId,
      storeId: storeMl,
      order: {
        externalOrderId: "D-INV-1",
        channel: "mercado_livre",
        providerStatus: "paid",
        providerCreatedAt: "2026-11-25T12:00:00.000Z",
        lines: [
          {
            externalLineId: "l1",
            externalItemId: "MLB-DASH",
            quantity: 1,
            unitPriceCents: 10000,
          },
          {
            externalLineId: "l2",
            externalItemId: "MLB-DASH",
            quantity: 1,
            unitPriceCents: 10000,
          },
        ],
        totalAmountCents: 10000,
        marketplaceFeeCents: 1000,
        metadata: {},
      },
    });

    const invoiceA = randomUUID();
    const invoiceB = randomUUID();
    await getDb().$client.query(
      `INSERT INTO invoices (id, owner_id, order_id, status, delivery_status)
       VALUES
         ($1, $3, $4, 'rejected', 'none'),
         ($2, $3, $4, 'authorized', 'pending')`,
      [invoiceA, invoiceB, auth.ownerId, orderId],
    );
    await getDb().$client.query(
      "UPDATE orders SET invoice_id = $1 WHERE id = $2 AND owner_id = $3",
      [invoiceB, orderId, auth.ownerId],
    );

    const dash = await getDashboard(request("/api/dashboard?period=7", auth));
    const body = await dash.json();
    expect(body.data.grossRevenueCents).toBe(10000);
    expect(body.data.estimatedProfit.profitCents).toBe(10000 - 1000 - 5000);
    expect(body.data.pendingInvoices.awaitingAuthorizationCount).toBe(0);
    expect(body.data.pendingInvoices.awaitingMarketplaceDeliveryCount).toBe(1);

    vi.useRealTimers();
  });

  it("rejects invalid period", async () => {
    const auth = await account();
    const dash = await getDashboard(request("/api/dashboard?period=15", auth));
    expect(dash.status).toBe(400);
  });
});

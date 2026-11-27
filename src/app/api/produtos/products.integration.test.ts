import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { Product } from "@/schemas/products";
import { POST as register } from "../auth/cadastro/route";
import { GET as getSettings } from "../configuracoes/route";

import { GET as list, POST as create } from "./route";
import { DELETE as remove, GET as get, PUT as update } from "./[id]/route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const emailSuffix = `@products-${testId}.example.test`;
const path = "/api/produtos";

const validProduct = {
  sku: "SKU-" + testId,
  title: "Camiseta de teste",
  description: "Produto usado na integração",
  costPriceCents: 2550,
  basePriceCents: 7990,
  stock: 8,
  ncm: "61091000",
  origin: "0",
  weightG: 300,
  dimensions: { lengthCm: 30, widthCm: 20, heightCm: 3 },
  images: ["https://example.test/produto.jpg"],
};

type Auth = { cookie: string; sessionId: string; ownerId: string };

function request(url: string, options: {
  method?: string;
  body?: object | string;
  cookie?: string;
  sessionId?: string;
  origin?: string;
} = {}) {
  const { method = "GET", body, cookie, sessionId, origin = appUrl } = options;
  const headers = new Headers({ origin });
  if (body) headers.set("content-type", "application/json");
  if (cookie) headers.set("cookie", cookie);
  if (sessionId) headers.set(sessionIdentityHeader, sessionId);
  return new NextRequest(appUrl + url, {
    method,
    headers,
    body: typeof body === "string" ? body : body && JSON.stringify(body),
  });
}

function item(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function account(): Promise<Auth> {
  const response = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: { name: "Vendedor", email: randomUUID() + emailSuffix, password: "senha-test-123" },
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

async function readProduct(response: Response): Promise<Product> {
  const body = await response.json();
  expect(body.success).toBe(true);
  return body.data;
}

async function createProduct(auth: Auth, input = validProduct) {
  const response = await create(request(path, { ...auth, method: "POST", body: input }));
  expect(response.status).toBe(201);
  return readProduct(response);
}

describe.skipIf(!databaseUrl)("product REST API in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("APP_URL", appUrl);
  });

  afterEach(async () => {
    await getDb().$client.query(
      `DELETE FROM order_items
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getDb().$client.query("DELETE FROM users WHERE email LIKE $1", ["%" + emailSuffix]);
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("requires authentication and the rendered session identity on mutations", async () => {
    const auth = await account();
    const product = await createProduct(auth);
    const url = `${path}/${product.id}`;

    expect((await list(request(path))).status).toBe(401);
    expect((await get(request(url), item(product.id))).status).toBe(401);
    expect((await create(request(path, { ...auth, sessionId: undefined, method: "POST", body: validProduct }))).status).toBe(428);
    expect((await update(request(url, {
      ...auth,
      sessionId: randomUUID(),
      method: "PUT",
      body: validProduct,
    }), item(product.id))).status).toBe(409);
    expect((await remove(request(url, {
      cookie: auth.cookie,
      method: "DELETE",
    }), item(product.id))).status).toBe(428);
  });

  it("creates, reads, edits, searches, filters, and deletes a product", async () => {
    const auth = await account();
    const product = await createProduct(auth);
    expect(product).toMatchObject({
      sku: validProduct.sku,
      title: validProduct.title,
      costPriceCents: 2550,
      basePriceCents: 7990,
      stock: 8,
      dimensions: { lengthCm: 30, widthCm: 20, heightCm: 3 },
    });

    const url = `${path}/${product.id}`;
    const read = await get(request(url, auth), item(product.id));
    expect(read.headers.get(sessionIdentityHeader)).toBe(auth.sessionId);
    expect(await readProduct(read)).toEqual(product);

    const changed = await readProduct(await update(request(url, {
      ...auth,
      method: "PUT",
      body: { ...validProduct, title: "Camiseta editada", stock: 0, basePriceCents: 8990 },
    }), item(product.id)));
    expect(changed).toMatchObject({ title: "Camiseta editada", stock: 0, basePriceCents: 8990 });

    const found = await list(request(path + "?q=editada&stock=out_of_stock", auth));
    expect(found.status).toBe(200);
    expect(found.headers.get(sessionIdentityHeader)).toBe(auth.sessionId);
    expect((await found.json()).data).toEqual([changed]);
    expect((await (await list(request(path + "?q=inexistente", auth))).json()).data).toEqual([]);
    expect((await (await list(request(path + "?stock=in_stock", auth))).json()).data).toEqual([]);

    const deletion = await remove(request(url, { ...auth, method: "DELETE" }), item(product.id));
    expect(deletion.status).toBe(200);
    expect(await deletion.json()).toEqual({ success: true, data: { id: product.id } });
    expect((await get(request(url, auth), item(product.id))).status).toBe(404);
  });

  it("keeps product ownership scoped to the cookie owner", async () => {
    const owner = await account();
    const stranger = await account();
    const product = await createProduct(owner);
    const url = `${path}/${product.id}`;

    expect((await get(request(url, stranger), item(product.id))).status).toBe(404);
    expect((await update(request(url, {
      ...stranger,
      method: "PUT",
      body: { ...validProduct, sku: "OUTRO-" + testId },
    }), item(product.id))).status).toBe(404);
    expect((await remove(request(url, { ...stranger, method: "DELETE" }), item(product.id))).status).toBe(404);
    expect((await (await list(request(path, stranger))).json()).data).toEqual([]);
    expect(await readProduct(await get(request(url, owner), item(product.id)))).toEqual(product);
  });

  it("returns Portuguese validation and duplicate SKU conflicts", async () => {
    const auth = await account();
    await createProduct(auth);

    const invalid = await create(request(path, {
      ...auth,
      method: "POST",
      body: { ...validProduct, sku: " ", ownerId: auth.ownerId },
    }));
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      success: false,
      error: { code: "DADOS_INVALIDOS", message: "Confira os dados informados e tente novamente." },
    });

    const duplicate = await create(request(path, {
      ...auth,
      method: "POST",
      body: { ...validProduct, title: "Mesmo SKU" },
    }));
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({
      success: false,
      error: { code: "SKU_DUPLICADO", message: "Já existe um produto com este SKU." },
    });
  });

  it("does not delete a product referenced by historical orders", async () => {
    const auth = await account();
    const product = await createProduct(auth);
    const storeId = randomUUID();
    const orderId = randomUUID();
    await getDb().$client.query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'mercado_livre', 'Loja histórica', $3, 'connected')`,
      [storeId, auth.ownerId, `shop-${testId}`],
    );
    await getDb().$client.query(
      `INSERT INTO orders (id, owner_id, store_id, external_order_id, buyer_data, total_amount_cents, status)
       VALUES ($1, $2, $3, $4, '{}', 7990, 'paid')`,
      [orderId, auth.ownerId, storeId, `order-${testId}`],
    );
    await getDb().$client.query(
      `INSERT INTO order_items (
        owner_id, order_id, product_id, external_line_id, external_item_id, quantity, unit_price_cents, unit_cost_cents
       ) VALUES ($1, $2, $3, 'line-1', 'item-1', 1, 7990, 2550)`,
      [auth.ownerId, orderId, product.id],
    );

    const response = await remove(request(`${path}/${product.id}`, {
      ...auth,
      method: "DELETE",
    }), item(product.id));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: "PRODUTO_COM_HISTORICO",
        message: "Este produto está vinculado a pedidos históricos e não pode ser excluído.",
      },
    });
    expect(await readProduct(await get(request(`${path}/${product.id}`, auth), item(product.id)))).toEqual(product);
  });

  it("rejects malformed filters and writes from a different origin", async () => {
    const auth = await account();
    expect((await list(request(path + "?stock=unknown", auth))).status).toBe(400);
    expect((await list(request(path + "?q=" + "x".repeat(201), auth))).status).toBe(400);
    expect((await create(request(path, {
      ...auth,
      method: "POST",
      body: validProduct,
      origin: "https://site.example.test",
    }))).status).toBe(403);
    expect((await get(request(path + "/not-a-uuid", auth), item("not-a-uuid"))).status).toBe(400);
  });
});

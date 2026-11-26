import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { FeeRule, FeeRuleInput } from "@/schemas/fee-rules";
import { findFeeRule } from "@/services/pricing";
import { POST as register } from "../auth/cadastro/route";
import { GET as getSettings } from "../configuracoes/route";

import { GET as list, POST as create } from "./route";
import { DELETE as remove, GET as get, PUT as update } from "./[id]/route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const templateId = randomUUID();
const emailSuffix = `@${testId}.example.test`;
const path = "/api/regras-de-taxas";

const defaults = {
  channel: "mercado_livre",
  listingType: "classic-" + testId,
  categoryId: null,
  commissionBps: 1200,
  fixedFeeCents: 600,
  shippingEstimateCents: 1000,
} satisfies FeeRuleInput;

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
    method, headers, body: typeof body === "string" ? body : body && JSON.stringify(body),
  });
}

function item(id: string) {
  return { params: Promise.resolve({ id }) };
}

async function account() {
  const registration = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: { name: "Vendedor", email: randomUUID() + emailSuffix, password: "senha-test-123" },
  }));
  expect(registration.status).toBe(201);
  const cookie = registration.headers.get("set-cookie")!.split(";")[0];
  const settings = await getSettings(request("/api/configuracoes", { cookie }));
  expect(settings.status).toBe(200);
  const sessionId = settings.headers.get(sessionIdentityHeader)!;
  expect(sessionId).toBeTruthy();
  return { cookie, sessionId };
}

async function readRule(response: Response): Promise<FeeRule> {
  const body = await response.json();
  expect(body.success).toBe(true);
  return body.data;
}

async function createRule(auth: Awaited<ReturnType<typeof account>>, body: FeeRuleInput = defaults) {
  const response = await create(request(path, { ...auth, method: "POST", body }));
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return readRule(response);
}

describe.skipIf(!databaseUrl)("private fee rules in PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("APP_URL", appUrl);
    await getDb().$client.query(
      `INSERT INTO fee_rules (id, channel, listing_type, commission_bps, fixed_fee_cents, shipping_estimate_cents, example_label)
       VALUES ($1, $2, $3, $4, $5, $6, 'Modelo de teste')`,
      [templateId, defaults.channel, defaults.listingType, defaults.commissionBps,
        defaults.fixedFeeCents, defaults.shippingEstimateCents],
    );
  });

  afterEach(async () => {
    await getDb().$client.query("DELETE FROM users WHERE email LIKE $1", ["%" + emailSuffix]);
  });

  afterAll(async () => {
    await getDb().$client.query("DELETE FROM fee_rules WHERE id = $1", [templateId]);
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("requires a cookie session on every endpoint", async () => {
    const url = path + "/" + templateId;
    const responses = await Promise.all([
      list(request(path)),
      create(request(path, { method: "POST", body: defaults })),
      get(request(url), item(templateId)),
      update(request(url, { method: "PUT", body: defaults }), item(templateId)),
      remove(request(url, { method: "DELETE" }), item(templateId)),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("allows creating, reading, editing, and deleting an override without changing the inherited model", async () => {
    const auth = await account();
    const template = await readRule(await get(request(path + "/" + templateId, auth), item(templateId)));
    expect(template).toEqual({
      ...defaults, id: templateId, source: "example", exampleLabel: "Modelo de teste",
    });
    const custom = await createRule(auth, { ...defaults, commissionBps: 1300 });
    expect(custom).toEqual({ ...defaults, commissionBps: 1300, id: expect.any(String), source: "custom", exampleLabel: null });
    const url = path + "/" + custom.id;
    expect(await readRule(await get(request(url, auth), item(custom.id)))).toEqual(custom);

    const read = await list(request(path + "?channel=mercado_livre", auth));
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(read.headers.get(sessionIdentityHeader)).toBe(auth.sessionId);
    const { data: visible } = await read.json();
    expect(visible).toEqual(expect.arrayContaining([template, custom]));
    expect(visible.every((rule: FeeRule) => rule.channel === "mercado_livre")).toBe(true);
    expect(findFeeRule(visible, defaults)).toEqual(custom);

    const changed = await update(request(url, {
      ...auth, method: "PUT", body: { ...defaults, commissionBps: 1400, shippingEstimateCents: 800 },
    }), item(custom.id));
    expect(changed.status).toBe(200);
    expect(await readRule(changed)).toEqual({ ...custom, commissionBps: 1400, shippingEstimateCents: 800 });

    const deletion = await remove(request(url, { ...auth, method: "DELETE" }), item(custom.id));
    expect(deletion.status).toBe(200);
    expect(await deletion.json()).toEqual({ success: true, data: { id: custom.id } });
    expect((await get(request(url, auth), item(custom.id))).status).toBe(404);
    const { data: remaining } = await (await list(request(path, auth))).json();
    expect(findFeeRule(remaining, defaults)).toEqual(template);
  });

  it("keeps rules private to each cookie owner and keeps example rows read-only", async () => {
    const a = await account();
    const b = await account();
    const owned = await createRule(a);
    const url = path + "/" + owned.id;
    const modelUrl = path + "/" + templateId;

    expect((await get(request(url, b), item(owned.id))).status).toBe(404);
    expect((await update(request(url, { ...b, method: "PUT", body: defaults }), item(owned.id))).status).toBe(404);
    expect((await remove(request(url, { ...b, method: "DELETE" }), item(owned.id))).status).toBe(404);
    expect((await update(request(modelUrl, { ...a, method: "PUT", body: defaults }), item(templateId))).status).toBe(404);
    expect((await remove(request(modelUrl, { ...a, method: "DELETE" }), item(templateId))).status).toBe(404);

    const { data: bRules } = await (await list(request(path, b))).json();
    expect(bRules).not.toContainEqual(owned);
    const bRule = await createRule(b, { ...defaults, commissionBps: 1500 });
    expect(bRule).toMatchObject({ commissionBps: 1500, source: "custom" });
    expect(await readRule(await get(request(url, a), item(owned.id)))).toEqual(owned);
    expect(await readRule(await get(request(modelUrl, b), item(templateId)))).toMatchObject({
      source: "example", commissionBps: 1200,
    });
  });

  it("rejects missing or changed session identity before any mutation", async () => {
    const a = await account();
    const b = await account();
    const owned = await createRule(b);
    const url = path + "/" + owned.id;

    for (const [sessionId, status] of [[undefined, 428], [a.sessionId, 409]] as const) {
      const cookie = b.cookie;
      const input = { ...defaults, listingType: "another-listing", commissionBps: 1800 };
      expect((await create(request(path, { cookie, sessionId, method: "POST", body: input }))).status).toBe(status);
      expect((await update(request(url, { cookie, sessionId, method: "PUT", body: input }), item(owned.id))).status).toBe(status);
      expect((await remove(request(url, { cookie, sessionId, method: "DELETE" }), item(owned.id))).status).toBe(status);
    }
    expect((await list(request(path, { ...b, sessionId: a.sessionId }))).status).toBe(409);
    expect((await get(request(url, { ...b, sessionId: a.sessionId }), item(owned.id))).status).toBe(409);
    const { data: bRules } = await (await list(request(path, b))).json();
    expect(bRules.filter((rule: FeeRule) => rule.source === "custom")).toEqual([owned]);
  });

  it("rejects authenticated writes from a different origin", async () => {
    const auth = await account();
    const owned = await createRule(auth);
    const url = path + "/" + owned.id;
    const options = { ...auth, origin: "https://site.example.test" };
    expect((await create(request(path, { ...options, method: "POST", body: defaults }))).status).toBe(403);
    expect((await update(request(url, { ...options, method: "PUT", body: defaults }), item(owned.id))).status).toBe(403);
    expect((await remove(request(url, { ...options, method: "DELETE" }), item(owned.id))).status).toBe(403);
  });

  it("returns Portuguese validation errors for malformed URLs and unsupported write fields", async () => {
    const auth = await account();
    const owned = await createRule(auth);
    const url = path + "/" + owned.id;
    const invalidBodies = [
      "{",
      { ...defaults, ownerId: randomUUID() },
      { ...defaults, exampleLabel: "modelo" },
      { ...defaults, commissionBps: 10_001 },
      { ...defaults, fixedFeeCents: -1 },
      { ...defaults, shippingEstimateCents: 2_147_483_648 },
      { ...defaults, categoryId: "  " },
      { ...defaults, listingType: "x\0y" },
    ];
    const responses = await Promise.all([
      ...invalidBodies.map((body) => create(request(path, { ...auth, method: "POST", body }))),
      update(request(url, { ...auth, method: "PUT", body: { ...defaults, source: "example" } }), item(owned.id)),
      list(request(path + "?channel=unknown", auth)),
      get(request(path + "/not-a-uuid", auth), item("not-a-uuid")),
      remove(request(path + "/not-a-uuid", { ...auth, method: "DELETE" }), item("not-a-uuid")),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        success: false,
        error: { code: "DADOS_INVALIDOS", message: "Confira os dados informados e tente novamente." },
      });
    }
  });

  it("returns a conflict for concurrent duplicate creates and preserves a rule after a conflicting update", async () => {
    const auth = await account();
    const responses = await Promise.all([
      create(request(path, { ...auth, method: "POST", body: defaults })),
      create(request(path, { ...auth, method: "POST", body: defaults })),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const conflict = responses.find((response) => response.status === 409)!;
    expect(await conflict.json()).toMatchObject({ success: false, error: { code: "REGRA_DE_TAXA_DUPLICADA" } });

    const category = await createRule(auth, { ...defaults, categoryId: "MLB123", commissionBps: 500 });
    const url = path + "/" + category.id;
    const failedUpdate = await update(request(url, { ...auth, method: "PUT", body: defaults }), item(category.id));
    expect(failedUpdate.status).toBe(409);
    expect(await readRule(await get(request(url, auth), item(category.id)))).toEqual(category);
  });
});

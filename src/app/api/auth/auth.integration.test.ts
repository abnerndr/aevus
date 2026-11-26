import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { GET as getSettings, PUT as putSettings } from "../configuracoes/route";
import { POST as login } from "./login/route";
import { POST as logout } from "./logout/route";
import { POST as register } from "./cadastro/route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const password = "minha senha de teste";
const accountEmailSuffix = `@${randomUUID()}.example.test`;

function request(
  path: string,
  { method = "GET", body, cookie, origin = appUrl, sessionId }: {
    method?: string;
    body?: object;
    cookie?: string;
    origin?: string | null;
    sessionId?: string;
  } = {},
) {
  const headers = new Headers();
  if (origin !== null) headers.set("origin", origin);
  if (body) headers.set("content-type", "application/json");
  if (cookie) headers.set("cookie", cookie);
  if (sessionId) headers.set("x-aevus-session-id", sessionId);
  return new NextRequest(appUrl + "/api/" + path, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
}

function account() {
  return { name: "Pessoa Vendedora", email: randomUUID() + accountEmailSuffix, password };
}

async function createAccount(input = account()) {
  const response = await register(request("auth/cadastro", { method: "POST", body: input }));
  expect(response.status).toBe(201);
  const { data: user } = await response.json();
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  expect(cookie).toMatch(/^aevus_session=[A-Za-z0-9_-]{43}$/);
  const session = await getDb().$client.query<{ id: string }>(
    "SELECT id FROM sessions WHERE token_hash = $1",
    [tokenHash(cookie!)],
  );
  return { user, cookie: cookie!, sessionId: session.rows[0].id };
}

function tokenHash(cookie: string) {
  return createHash("sha256").update(cookie.split("=")[1]).digest("hex");
}

describe.skipIf(!databaseUrl)("authentication and preferences in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("APP_URL", appUrl);
  });

  afterEach(async () => {
    await getDb().$client.query("DELETE FROM users WHERE email LIKE $1", ["%" + accountEmailSuffix]);
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("normalizes account data and stores hashes for credentials and the session", async () => {
    const input = account();
    const { user, cookie } = await createAccount({
      ...input,
      name: "  Pessoa Vendedora  ",
      email: " " + input.email.toUpperCase() + " ",
    });
    expect(user).toEqual({ id: expect.any(String), name: input.name, email: input.email });
    const result = await getDb().$client.query(
      "SELECT password_hash, token_hash, expires_at FROM users JOIN sessions ON owner_id = users.id WHERE users.id = $1",
      [user.id],
    );
    expect(result.rows[0].password_hash).toMatch(/^scrypt:/);
    expect(result.rows[0].password_hash).not.toContain(input.password);
    expect(result.rows[0].token_hash).toBe(tokenHash(cookie));
    expect(result.rows[0].expires_at.getTime()).toBeGreaterThan(Date.now());
  });

  it("rejects duplicate emails regardless of case", async () => {
    const input = account();
    await createAccount(input);
    const response = await register(request("auth/cadastro", {
      method: "POST",
      body: { ...input, email: input.email.toUpperCase() },
    }));
    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("issues a fresh cookie for valid login and revokes the cookie it replaces", async () => {
    const input = account();
    const first = await createAccount(input);
    const response = await login(request("auth/login", {
      method: "POST",
      body: { email: input.email, password },
      cookie: first.cookie,
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: first.user });
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/; Path=\//);
    expect(setCookie).toMatch(/; HttpOnly/i);
    expect(setCookie).toMatch(/; SameSite=lax/i);
    const renewedCookie = setCookie.split(";")[0];
    expect(renewedCookie).not.toBe(first.cookie);
    expect((await getSettings(request("configuracoes", { cookie: first.cookie }))).status).toBe(401);
    expect((await getSettings(request("configuracoes", { cookie: renewedCookie }))).status).toBe(200);
  });

  it("sets the Secure attribute when issuing a cookie in production", async () => {
    const input = account();
    await createAccount(input);
    const environment = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "production");
    try {
      const response = await login(request("auth/login", {
        method: "POST",
        body: { email: input.email, password },
      }));
      expect(response.headers.get("set-cookie")).toMatch(/; Secure(?:;|$)/i);
    } finally {
      vi.stubEnv("NODE_ENV", environment);
    }
  });

  it("returns the same login error for an unknown account and an incorrect password", async () => {
    const input = account();
    await createAccount(input);
    const unknown = await login(request("auth/login", {
      method: "POST", body: { email: account().email, password },
    }));
    const incorrect = await login(request("auth/login", {
      method: "POST", body: { email: input.email, password: "outra senha" },
    }));
    expect(unknown.status).toBe(401);
    expect(incorrect.status).toBe(401);
    expect(incorrect.headers.get("set-cookie")).toBeNull();
    expect(await unknown.json()).toEqual(await incorrect.json());
  });

  it("rejects malformed JSON and invalid payloads without issuing a cookie", async () => {
    const malformed = await register(new NextRequest(appUrl + "/api/auth/cadastro", {
      method: "POST", headers: { origin: appUrl, "content-type": "application/json" }, body: "{",
    }));
    const invalid = await register(request("auth/cadastro", {
      method: "POST", body: { name: "", email: "inválido", password: "curta" },
    }));
    expect(malformed.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get("set-cookie")).toBeNull();
  });

  it("requires the configured Origin for authentication and settings mutations", async () => {
    const input = account();
    const { cookie } = await createAccount(input);
    const badRegistration = await register(request("auth/cadastro", {
      method: "POST", origin: "https://other.example.test", body: account(),
    }));
    const badLogin = await login(request("auth/login", {
      method: "POST", origin: null, body: { email: input.email, password },
    }));
    const badUpdate = request("configuracoes", {
      method: "PUT", origin: "https://other.example.test", cookie,
      body: { minimumMarginBps: 300, defaultTaxRateBps: 100 },
    });
    badUpdate.headers.set("x-forwarded-host", "other.example.test");
    badUpdate.headers.set("x-forwarded-proto", "https");
    const badLogout = await logout(request("auth/logout", { method: "POST", origin: null, cookie }));
    expect(badRegistration.status).toBe(403);
    expect(badLogin.status).toBe(403);
    expect((await putSettings(badUpdate)).status).toBe(403);
    expect(badLogout.status).toBe(403);
    const validRead = await getSettings(request("configuracoes", { cookie }));
    expect(await validRead.json()).toEqual({
      success: true, data: { minimumMarginBps: 0, defaultTaxRateBps: 0 },
    });
  });

  it("fails closed when APP_URL has no HTTP origin", async () => {
    vi.stubEnv("APP_URL", "file:///invalid-origin");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await register(request("auth/cadastro", {
        method: "POST", origin: "null", body: account(),
      }));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        success: false,
        error: { code: "ERRO_INTERNO", message: "Não foi possível concluir a solicitação. Tente novamente." },
      });
      expect(response.headers.get("set-cookie")).toBeNull();
    } finally {
      log.mockRestore();
      vi.stubEnv("APP_URL", appUrl);
    }
  });

  it("requires a valid session on both settings methods and rejects expired sessions", async () => {
    expect((await getSettings(request("configuracoes"))).status).toBe(401);
    expect((await putSettings(request("configuracoes", {
      method: "PUT", body: { minimumMarginBps: 500, defaultTaxRateBps: 650 },
    }))).status).toBe(401);
    const { cookie } = await createAccount();
    await getDb().$client.query("UPDATE sessions SET expires_at = now() WHERE token_hash = $1", [tokenHash(cookie)]);
    expect((await getSettings(request("configuracoes", { cookie }))).status).toBe(401);
  });

  it("keeps other browsers signed in during concurrent login and logout", async () => {
    const input = account();
    const first = await createAccount(input);
    const credentials = { email: input.email, password };
    const anotherBrowser = await login(request("auth/login", { method: "POST", body: credentials }));
    const anotherCookie = anotherBrowser.headers.get("set-cookie")!.split(";")[0];
    const [renewed, loggedOut] = await Promise.all([
      login(request("auth/login", { method: "POST", body: credentials, cookie: first.cookie })),
      logout(request("auth/logout", { method: "POST", cookie: first.cookie })),
    ]);
    expect(renewed.status).toBe(200);
    expect([200, 401]).toContain(loggedOut.status);
    const renewedCookie = renewed.headers.get("set-cookie")!.split(";")[0];
    expect((await getSettings(request("configuracoes", { cookie: first.cookie }))).status).toBe(401);
    expect((await getSettings(request("configuracoes", { cookie: renewedCookie }))).status).toBe(200);
    expect((await getSettings(request("configuracoes", { cookie: anotherCookie }))).status).toBe(200);
  });

  it("does not expire a newer cookie when an old logout arrives", async () => {
    const a = await createAccount();
    const b = await createAccount();
    const stale = await logout(request("auth/logout", {
      method: "POST", cookie: b.cookie, sessionId: a.sessionId,
    }));
    expect(stale.status).toBe(409);
    expect(stale.headers.get("set-cookie")).toBeNull();
    expect((await getSettings(request("configuracoes", { cookie: b.cookie }))).status).toBe(200);
  });

  it("does not send a cookie expiration when the presented session is already revoked", async () => {
    const { cookie, sessionId } = await createAccount();
    const first = await logout(request("auth/logout", { method: "POST", cookie, sessionId }));
    const repeated = await logout(request("auth/logout", { method: "POST", cookie, sessionId }));
    expect(first.status).toBe(200);
    expect(repeated.status).toBe(401);
    expect(repeated.headers.get("set-cookie")).toBeNull();
  });

  it("clears the cookie and revokes the server session on logout", async () => {
    const { cookie } = await createAccount();
    const response = await logout(request("auth/logout", { method: "POST", cookie }));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(/aevus_session=;.*Max-Age=0/i);
    expect((await getSettings(request("configuracoes", { cookie }))).status).toBe(401);
    const result = await getDb().$client.query("SELECT 1 FROM sessions WHERE token_hash = $1", [tokenHash(cookie)]);
    expect(result.rowCount).toBe(0);
  });

  it("rejects reads and writes bound to a different session than the cookie", async () => {
    const a = await createAccount();
    const b = await createAccount();
    const stale = { cookie: b.cookie, sessionId: a.sessionId };
    const read = await getSettings(request("configuracoes", stale));
    const write = await putSettings(request("configuracoes", {
      ...stale, method: "PUT", body: { minimumMarginBps: 9000, defaultTaxRateBps: 8000 },
    }));
    expect(read.status).toBe(409);
    expect(write.status).toBe(409);
    expect(await write.json()).toMatchObject({ success: false, error: { code: "SESSAO_ALTERADA" } });
    const otherRead = await getSettings(request("configuracoes", { cookie: b.cookie, sessionId: b.sessionId }));
    expect(otherRead.headers.get("x-aevus-session-id")).toBe(b.sessionId);
    expect(await otherRead.json()).toEqual({
      success: true, data: { minimumMarginBps: 0, defaultTaxRateBps: 0 },
    });
  });

  it("requires the form's session identity for preference writes", async () => {
    const { cookie } = await createAccount();
    const response = await putSettings(request("configuracoes", {
      method: "PUT", cookie, body: { minimumMarginBps: 1025, defaultTaxRateBps: 650 },
    }));
    expect(response.status).toBe(428);
  });

  it("isolates preferences by session owner and rejects attempts to supply a different owner", async () => {
    const a = await createAccount();
    const b = await createAccount();
    const body = { minimumMarginBps: 1025, defaultTaxRateBps: 650 };
    await getDb().$client.query("INSERT INTO user_preferences (owner_id, theme) VALUES ($1, 'dark')", [a.user.id]);

    const invalidUpdate = await putSettings(request("configuracoes", {
      method: "PUT", cookie: a.cookie, sessionId: a.sessionId, body: { ...body, ownerId: b.user.id },
    }));
    expect(invalidUpdate.status).toBe(400);
    const update = await putSettings(request("configuracoes", {
      method: "PUT", cookie: a.cookie, sessionId: a.sessionId, body,
    }));
    expect(update.status).toBe(200);
    expect(update.headers.get("cache-control")).toBe("no-store");
    expect(await update.json()).toEqual({ success: true, data: body });
    const ownerRead = await getSettings(request("configuracoes", { cookie: a.cookie }));
    expect(ownerRead.headers.get("cache-control")).toBe("no-store");
    expect(await ownerRead.json()).toEqual({ success: true, data: body });
    const otherRead = await getSettings(request("configuracoes", { cookie: b.cookie }));
    expect(await otherRead.json()).toEqual({
      success: true, data: { minimumMarginBps: 0, defaultTaxRateBps: 0 },
    });
    const theme = await getDb().$client.query("SELECT theme FROM user_preferences WHERE owner_id = $1", [a.user.id]);
    expect(theme.rows[0].theme).toBe("dark");
  });

  it("rejects invalid basis points and accepts rates at their boundaries", async () => {
    const { cookie, sessionId } = await createAccount();
    for (const rate of [-1, 10001, 12.5, "100", null]) {
      const invalid = await putSettings(request("configuracoes", {
        method: "PUT", cookie, sessionId, body: { minimumMarginBps: rate, defaultTaxRateBps: 0 },
      }));
      expect(invalid.status).toBe(400);
    }
    const valid = await putSettings(request("configuracoes", {
      method: "PUT", cookie, sessionId, body: { minimumMarginBps: 0, defaultTaxRateBps: 10000 },
    }));
    expect(valid.status).toBe(200);
  });
});

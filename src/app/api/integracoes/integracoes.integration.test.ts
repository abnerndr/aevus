import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getPool } from "@/db/client";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { POST as register } from "../auth/cadastro/route";
import { GET as getSettings } from "../configuracoes/route";

import { GET as listIntegrations } from "./route";
import { POST as connect } from "./[channel]/conectar/route";
import { POST as testConnection } from "./[channel]/testar/route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const testId = randomUUID();
const emailSuffix = `@integracoes-${testId}.example.test`;
const encryptionKey = randomBytes(32).toString("base64");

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

function channelParams(channel: string) {
  return { params: Promise.resolve({ channel }) };
}

async function account(email = randomUUID() + emailSuffix): Promise<Auth> {
  const response = await register(request("/api/auth/cadastro", {
    method: "POST",
    body: { name: "Vendedor", email, password: "senha-test-123" },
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

describe.skipIf(!databaseUrl)("integrations API in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl);
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey);
  });

  afterEach(async () => {
    await getPool().query(
      `DELETE FROM sync_logs
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getPool().query(
      `DELETE FROM marketplace_credentials
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getPool().query(
      `DELETE FROM stores
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getPool().query(
      `DELETE FROM sessions
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getPool().query(
      `DELETE FROM user_preferences
       WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`,
      ["%" + emailSuffix],
    );
    await getPool().query(`DELETE FROM users WHERE email LIKE $1`, ["%" + emailSuffix]);
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("lists three channel cards without credentials and with disconnected status", async () => {
    const auth = await account();
    const response = await listIntegrations(request("/api/integracoes?logs=1", auth));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.channels).toHaveLength(3);
    for (const channel of body.data.channels) {
      expect(channel.adapterAvailable).toBe(true);
      expect(channel.status).toBe("disconnected");
      expect(channel.statusLabel).toBe("Desconectado");
      expect(channel.store).toBeNull();
      expect(channel.guide.prerequisites.length).toBeGreaterThan(0);
      expect(channel.guide.officialLinks.length).toBeGreaterThan(0);
      expect(channel.guide.officialLinks[0].url).toMatch(/^https:\/\//);
      expect(channel).not.toHaveProperty("accessToken");
      expect(channel).not.toHaveProperty("refreshToken");
      expect(channel).not.toHaveProperty("extras");
    }
    expect(body.data.logs).toEqual([]);
  });

  it("refuses ML/Shopee/TikTok connect without server credentials", async () => {
    const auth = await account();
    const other = await account();

    const connectResponse = await connect(
      request("/api/integracoes/mercado_livre/conectar", { ...auth, method: "POST", body: {} }),
      channelParams("mercado_livre"),
    );
    expect(connectResponse.status).toBe(503);
    const connectBody = await connectResponse.json();
    expect(connectBody.error.code).toBe("ML_NAO_CONFIGURADO");
    expect(connectBody.error.message).toMatch(/ML_APP_ID|CLIENT_SECRET|Configure/i);

    const shopeeConnect = await connect(
      request("/api/integracoes/shopee/conectar", { ...auth, method: "POST", body: {} }),
      channelParams("shopee"),
    );
    expect(shopeeConnect.status).toBe(503);
    const shopeeBody = await shopeeConnect.json();
    expect(shopeeBody.error.code).toBe("SHOPEE_NAO_CONFIGURADO");
    expect(shopeeBody.error.message).toMatch(/SHOPEE_PARTNER_ID|PARTNER_KEY|Configure/i);

    const tiktokConnect = await connect(
      request("/api/integracoes/tiktok_shop/conectar", { ...auth, method: "POST", body: {} }),
      channelParams("tiktok_shop"),
    );
    expect(tiktokConnect.status).toBe(503);
    const tiktokBody = await tiktokConnect.json();
    expect(tiktokBody.error.code).toBe("TIKTOK_NAO_CONFIGURADO");
    expect(tiktokBody.error.message).toMatch(/TIKTOK_SHOP_APP_KEY|APP_SECRET|SERVICE_ID|Configure/i);

    const testResponse = await testConnection(
      request("/api/integracoes/tiktok_shop/testar", { ...auth, method: "POST", body: {} }),
      channelParams("tiktok_shop"),
    );
    // Available adapter but no connected store yet.
    expect(testResponse.status).toBe(409);

    const listed = await listIntegrations(request("/api/integracoes?logs=1", auth));
    const listedBody = await listed.json();
    expect(listedBody.data.logs.length).toBeGreaterThanOrEqual(3);
    for (const log of listedBody.data.logs) {
      expect(log.errorDetail).not.toMatch(/Bearer |access_token|Authorization/i);
      expect(log.payloadSummary?.actionId).toBeTruthy();
      expect(log.payloadSummary).not.toHaveProperty("accessToken");
    }

    const otherListed = await listIntegrations(request("/api/integracoes?logs=1", other));
    const otherBody = await otherListed.json();
    expect(otherBody.data.logs).toEqual([]);
  });

  it("starts Mercado Livre OAuth with authorizationUrl when ML credentials are configured", async () => {
    vi.stubEnv("ML_APP_ID", "app-123");
    vi.stubEnv("ML_CLIENT_SECRET", "secret-xyz");
    const auth = await account();

    const connectResponse = await connect(
      request("/api/integracoes/mercado_livre/conectar", { ...auth, method: "POST", body: {} }),
      channelParams("mercado_livre"),
    );
    expect(connectResponse.status).toBe(200);
    const body = await connectResponse.json();
    expect(body.success).toBe(true);
    expect(body.data.started).toBe(true);
    expect(body.data.authorizationUrl).toContain("client_id=app-123");
    expect(body.data.authorizationUrl).toContain("state=");
    expect(body.data.authorizationUrl).toContain(encodeURIComponent(
      "https://app.example.test/api/integracoes/mercado_livre/callback",
    ));

    const listed = await listIntegrations(request("/api/integracoes?logs=1", auth));
    const listedBody = await listed.json();
    const ml = listedBody.data.channels.find((c: { channel: string }) => c.channel === "mercado_livre");
    expect(ml.status).toBe("pending");
    expect(ml.store).toBeTruthy();

    vi.stubEnv("ML_APP_ID", "");
    vi.stubEnv("ML_CLIENT_SECRET", "");
  });

  it("redacts secrets when writing sync logs through the service", async () => {
    const auth = await account();
    const { writeSyncLog, listSyncLogs } = await import("@/services/sync-logs");

    await writeSyncLog({
      ownerId: auth.ownerId,
      channel: "tiktok_shop",
      action: "upload_invoice",
      status: "error",
      payloadSummary: {
        actionId: "inv-1",
        accessToken: "should-drop",
        packageId: "pkg-9",
      },
      errorDetail: "Authorization: Bearer super-secret XML <?xml version='1.0'?><nfeProc></nfeProc> CPF 529.982.247-25",
    });

    const logs = await listSyncLogs(auth.ownerId);
    expect(logs).toHaveLength(1);
    expect(logs[0].payloadSummary).toEqual({ actionId: "inv-1", packageId: "pkg-9" });
    expect(logs[0].errorDetail).not.toMatch(/super-secret/);
    expect(logs[0].errorDetail).not.toMatch(/529\.982\.247-25/);
    expect(logs[0].errorDetail).not.toMatch(/<nfeProc/);
  });

  it("persists encrypted credentials with shop_cipher extras without exposing them in public DTO", async () => {
    const auth = await account();
    const storeId = randomUUID();
    await getPool().query(
      `INSERT INTO stores (id, owner_id, channel, shop_name, external_shop_id, status)
       VALUES ($1, $2, 'tiktok_shop', 'Loja TT', 'shop-1', 'connected')`,
      [storeId, auth.ownerId],
    );

    const { saveMarketplaceCredentials, loadMarketplaceCredentials } =
      await import("@/services/marketplace-credentials");

    await saveMarketplaceCredentials({
      storeId,
      ownerId: auth.ownerId,
      accessToken: "access-live",
      refreshToken: "refresh-live",
      scopes: ["seller.order.info"],
      extras: { shopCipher: "cipher-secret" },
    });

    const loaded = await loadMarketplaceCredentials(auth.ownerId, storeId);
    expect(loaded?.accessToken).toBe("access-live");
    expect(loaded?.refreshToken).toBe("refresh-live");
    expect(loaded?.extras.shopCipher).toBe("cipher-secret");

    const raw = await getPool().query(
      `SELECT access_token_enc, refresh_token_enc FROM marketplace_credentials WHERE store_id = $1`,
      [storeId],
    );
    expect(raw.rows[0].access_token_enc).not.toContain("access-live");
    expect(raw.rows[0].access_token_enc).not.toContain("cipher-secret");
    expect(raw.rows[0].refresh_token_enc).not.toContain("refresh-live");

    const listed = await listIntegrations(request("/api/integracoes", auth));
    const body = await listed.json();
    const tiktok = body.data.channels.find((c: { channel: string }) => c.channel === "tiktok_shop");
    expect(tiktok.status).toBe("connected");
    expect(tiktok.statusLabel).toBe("Conectado");
    expect(JSON.stringify(tiktok)).not.toMatch(/access-live|cipher-secret|refresh-live/);
  });

  it("requires session identity on connect mutation", async () => {
    const auth = await account();
    const response = await connect(
      request("/api/integracoes/mercado_livre/conectar", {
        method: "POST",
        cookie: auth.cookie,
        body: {},
      }),
      channelParams("mercado_livre"),
    );
    expect(response.status).toBe(428);
  });
});

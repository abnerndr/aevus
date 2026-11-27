import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { createCredentialCipher } from "@/lib/credential-crypto";
import { buildPkcs12Fixture } from "@/testing/pkcs12-fixture";
import { POST as register } from "../../auth/cadastro/route";
import { GET, PUT } from "./route";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.TEST_DATABASE_URL;
const appUrl = "https://app.example.test";
const password = "minha senha de teste";
const accountEmailSuffix = `@fiscal-${randomUUID()}.example.test`;
const encryptionKey = randomBytes(32);

function request(
  path: string,
  {
    method = "GET",
    body,
    cookie,
    origin = appUrl,
    sessionId,
  }: {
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
  return new NextRequest(`${appUrl}/api/${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
}

function tokenHash(cookie: string) {
  return createHash("sha256").update(cookie.split("=")[1]!).digest("hex");
}

async function createAccount() {
  const input = {
    name: "Vendedora Fiscal",
    email: `${randomUUID()}${accountEmailSuffix}`,
    password,
  };
  const response = await register(request("auth/cadastro", { method: "POST", body: input }));
  expect(response.status).toBe(201);
  const { data: user } = await response.json();
  const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
  const session = await getDb().$client.query<{ id: string }>(
    "SELECT id FROM sessions WHERE token_hash = $1",
    [tokenHash(cookie)],
  );
  return { user, cookie, sessionId: session.rows[0]!.id };
}

const baseProfile = {
  taxRegime: "MEI" as const,
  cnpj: "11222333000181",
  razaoSocial: "Comércio MEI",
  ie: "ISENTO",
  defaultCfop: "5102",
  defaultCsosn: "102",
  address: {
    street: "Rua das Flores",
    number: "100",
    neighborhood: "Centro",
    city: "São Paulo",
    state: "SP",
    postalCode: "01001000",
    municipalityCode: "3550308",
  },
};

describe.skipIf(!databaseUrl)("fiscal profile API in PostgreSQL", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", databaseUrl!);
    vi.stubEnv("APP_URL", appUrl);
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", encryptionKey.toString("base64"));
  });

  afterEach(async () => {
    await getDb().$client.query("DELETE FROM users WHERE email LIKE $1", [`%${accountEmailSuffix}`]);
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
  });

  it("saves a valid A1 upload encrypted and omits secrets from GET", async () => {
    const account = await createAccount();
    const pfx = buildPkcs12Fixture({ password: "senha-certificado" });
    const put = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: account.sessionId,
      body: {
        ...baseProfile,
        certificate: {
          pfxBase64: pfx.toString("base64"),
          password: "senha-certificado",
        },
      },
    }));
    expect(put.status).toBe(200);
    const saved = await put.json();
    expect(saved.data.certificate.present).toBe(true);
    expect(saved.data.crt).toBe(4);
    expect(JSON.stringify(saved)).not.toMatch(/senha-certificado/);
    expect(JSON.stringify(saved)).not.toMatch(/pfxBase64|BEGIN|certificateA1Enc/);

    const row = await getDb().$client.query<{
      certificate_a1_enc: string;
      certificate_password_enc: string;
    }>("SELECT certificate_a1_enc, certificate_password_enc FROM fiscal_profiles WHERE owner_id = $1", [
      account.user.id,
    ]);
    expect(row.rows[0]!.certificate_a1_enc).toMatch(/^v1\./);
    expect(row.rows[0]!.certificate_password_enc).toMatch(/^v1\./);
    expect(row.rows[0]!.certificate_a1_enc).not.toContain(pfx.toString("base64"));
    const cipher = createCredentialCipher(encryptionKey);
    expect(cipher.decrypt(row.rows[0]!.certificate_password_enc).toString("utf8")).toBe("senha-certificado");
    expect(cipher.decrypt(row.rows[0]!.certificate_a1_enc)).toEqual(pfx);

    const get = await GET(request("configuracoes/fiscal", {
      cookie: account.cookie,
      sessionId: account.sessionId,
    }));
    expect(get.status).toBe(200);
    const body = await get.json();
    expect(body.data.certificate.present).toBe(true);
    expect(body.data.certificate.trustChainValidated).toBe(false);
    expect(JSON.stringify(body)).not.toMatch(/senha-certificado/);
  });

  it("rejects wrong certificate password and malformed PKCS#12", async () => {
    const account = await createAccount();
    const pfx = buildPkcs12Fixture({ password: "correta" });

    const wrong = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: account.sessionId,
      body: {
        ...baseProfile,
        certificate: { pfxBase64: pfx.toString("base64"), password: "errada" },
      },
    }));
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toMatchObject({
      success: false,
      error: { code: "SENHA_INVALIDA" },
    });

    const malformed = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: account.sessionId,
      body: {
        ...baseProfile,
        certificate: { pfxBase64: Buffer.from("lixo").toString("base64"), password: "x" },
      },
    }));
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error.code).toBe("ARQUIVO_INVALIDO");
  });

  it("rejects A1 upload when certificate CNPJ differs from profile CNPJ", async () => {
    const account = await createAccount();
    const pfx = buildPkcs12Fixture({ password: "senha-certificado", cnpj: "11222333000181" });

    const mismatch = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: account.sessionId,
      body: {
        ...baseProfile,
        cnpj: "12ABC34501DE35",
        certificate: {
          pfxBase64: pfx.toString("base64"),
          password: "senha-certificado",
        },
      },
    }));
    expect(mismatch.status).toBe(400);
    const body = await mismatch.json();
    expect(body).toMatchObject({
      success: false,
      error: { code: "CNPJ_DIVERGENTE" },
    });
    expect(body.error.message).toMatch(/CNPJ/i);
    expect(body.error.message).toMatch(/não confere|diverge|mesmo CNPJ/i);

    const row = await getDb().$client.query(
      "SELECT 1 FROM fiscal_profiles WHERE owner_id = $1",
      [account.user.id],
    );
    expect(row.rowCount).toBe(0);
  });

  it("reports structuralValidation inspection_failed when stored A1 cannot be reinspected", async () => {
    const account = await createAccount();
    const pfx = buildPkcs12Fixture({ password: "senha-certificado" });
    const put = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: account.sessionId,
      body: {
        ...baseProfile,
        certificate: {
          pfxBase64: pfx.toString("base64"),
          password: "senha-certificado",
        },
      },
    }));
    expect(put.status).toBe(200);

    await getDb().$client.query(
      "UPDATE fiscal_profiles SET certificate_a1_enc = $1 WHERE owner_id = $2",
      ["v1.corrompido.nao-e-ciphertext-valido", account.user.id],
    );

    const get = await GET(request("configuracoes/fiscal", {
      cookie: account.cookie,
      sessionId: account.sessionId,
    }));
    expect(get.status).toBe(200);
    const body = await get.json();
    expect(body.data.certificate.present).toBe(true);
    expect(body.data.certificate.structuralValidation).toBe("inspection_failed");
    expect(JSON.stringify(body)).not.toMatch(/senha-certificado/);
  });

  it("isolates fiscal profiles between owners", async () => {
    const ownerA = await createAccount();
    const ownerB = await createAccount();

    await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: ownerA.cookie,
      sessionId: ownerA.sessionId,
      body: { ...baseProfile, razaoSocial: "Perfil A" },
    }));

    const fromB = await GET(request("configuracoes/fiscal", {
      cookie: ownerB.cookie,
      sessionId: ownerB.sessionId,
    }));
    expect(fromB.status).toBe(200);
    expect(await fromB.json()).toEqual({ success: true, data: null });

    const putB = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: ownerB.cookie,
      sessionId: ownerB.sessionId,
      body: {
        ...baseProfile,
        taxRegime: "SIMPLES_NACIONAL",
        defaultCsosn: "101",
        razaoSocial: "Perfil B",
        cnpj: "12ABC34501DE35",
      },
    }));
    expect(putB.status).toBe(200);
    expect((await putB.json()).data.crt).toBe(1);

    const fromA = await GET(request("configuracoes/fiscal", {
      cookie: ownerA.cookie,
      sessionId: ownerA.sessionId,
    }));
    expect((await fromA.json()).data.razaoSocial).toBe("Perfil A");
  });

  it("requires session identity on mutations", async () => {
    const account = await createAccount();
    const missing = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      body: baseProfile,
    }));
    expect(missing.status).toBe(428);

    const stale = await PUT(request("configuracoes/fiscal", {
      method: "PUT",
      cookie: account.cookie,
      sessionId: randomUUID(),
      body: baseProfile,
    }));
    expect(stale.status).toBe(409);
  });
});

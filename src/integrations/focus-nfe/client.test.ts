import { describe, expect, it, vi } from "vitest";

import { createFocusNfeClient } from "./client";
import { loadFocusNfeConfig } from "./config";
import type { FocusHttpRequest, FocusHttpResponse } from "./http";

function jsonResponse(status: number, body: unknown): FocusHttpResponse {
  const text = JSON.stringify(body);
  return {
    status,
    headers: { get: () => "application/json" },
    text: async () => text,
    arrayBuffer: async () => Buffer.from(text),
    json: async () => body,
  };
}

describe("Focus NFe client", () => {
  it("uses Basic(token:) and never treats master token as emission auth for companies vs nfe", async () => {
    const calls: FocusHttpRequest[] = [];
    const transport = vi.fn(async (request: FocusHttpRequest): Promise<FocusHttpResponse> => {
      calls.push(request);
      if (request.url.includes("/empresas")) {
        return jsonResponse(200, {
          id: "emp-1",
          cnpj: "11222333000181",
          token_homologacao: "tok-homolog-issuer",
          token_producao: "tok-prod-issuer",
        });
      }
      return jsonResponse(202, {
        status: "processando_autorizacao",
        ref: "ref-1",
      });
    });

    const config = loadFocusNfeConfig({
      FOCUS_NFE_MASTER_TOKEN: "master-admin",
      FOCUS_NFE_ENVIRONMENT: "homologacao",
    });
    const client = createFocusNfeClient({ config, transport });

    const company = await client.createCompany({
      nome: "Loja",
      cnpj: "11222333000181",
      regimeTributario: 4,
      logradouro: "Rua",
      numero: "1",
      bairro: "Centro",
      municipio: "São Paulo",
      uf: "SP",
      cep: "01001000",
      arquivoCertificadoBase64: "AAA",
      senhaCertificado: "senha",
      certificadoEspecifico: true,
    });
    expect(company.ok).toBe(true);
    if (!company.ok) return;
    expect(company.data.tokenHomologacao).toBe("tok-homolog-issuer");
    expect(calls[0]?.headers?.Authorization).toBe(
      `Basic ${Buffer.from("master-admin:", "utf8").toString("base64")}`,
    );

    await client.emitNfe({
      emissionToken: company.data.tokenHomologacao,
      ref: "ref-1",
      payload: { cnpj_emitente: "11222333000181" },
    });
    expect(calls[1]?.headers?.Authorization).toBe(
      `Basic ${Buffer.from("tok-homolog-issuer:", "utf8").toString("base64")}`,
    );
    expect(calls[1]?.headers?.Authorization).not.toContain(
      Buffer.from("master-admin:", "utf8").toString("base64"),
    );
  });

  it("marks POST network failures as ambiguous and refuses untrusted download redirects", async () => {
    const failing = createFocusNfeClient({
      config: loadFocusNfeConfig({ FOCUS_NFE_ENVIRONMENT: "homologacao" }),
      transport: async () => {
        throw new Error("socket hang up");
      },
    });
    const emit = await failing.emitNfe({
      emissionToken: "tok",
      ref: "r1",
      payload: {},
    });
    expect(emit.ok).toBe(false);
    if (emit.ok) return;
    expect(emit.ambiguous).toBe(true);

    const client = createFocusNfeClient({
      config: loadFocusNfeConfig({ FOCUS_NFE_ENVIRONMENT: "homologacao" }),
      transport: async () => ({
        status: 302,
        headers: { get: (name: string) => (name.toLowerCase() === "location" ? "https://evil.example/x" : null) },
        text: async () => "",
        arrayBuffer: async () => new ArrayBuffer(0),
        json: async () => ({}),
      }),
    });
    const download = await client.downloadFile({
      emissionToken: "tok",
      pathOrUrl: "/arquivos/nota.xml",
    });
    expect(download.ok).toBe(false);
    if (download.ok) return;
    expect(download.code).toBe("FOCUS_REDIRECT_NAO_CONFIAVEL");
  });

  it("preserves alphanumeric access keys from Focus responses", async () => {
    const alpha = "352607ABCDE01200018155001000000123123456789A";
    const client = createFocusNfeClient({
      config: loadFocusNfeConfig({ FOCUS_NFE_ENVIRONMENT: "homologacao" }),
      transport: async () => jsonResponse(200, {
        status: "autorizado",
        chave_nfe: `NFe${alpha}`,
        caminho_xml_nota_fiscal: "/arquivos/1.xml",
        caminho_danfe: "/arquivos/1.pdf",
      }),
    });
    const doc = await client.getNfe({ emissionToken: "tok", ref: "r1" });
    expect(doc.ok).toBe(true);
    if (!doc.ok) return;
    expect(doc.data.accessKey).toBe(alpha);
    expect(client.mapDocumentStatus(doc.data)).toBe("authorized");
  });
});

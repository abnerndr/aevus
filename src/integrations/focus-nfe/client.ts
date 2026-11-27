import {
  focusBasicAuthHeader,
  isFocusDownloadOrigin,
  type FocusNfeConfig,
} from "./config";
import { defaultFocusTransport, type FocusHttpTransport } from "./http";
import { normalizeNfeAccessKey } from "./access-key";
import { translateSefazMessage } from "./sefaz-errors";

export type FocusNfeStatus =
  | "processando_autorizacao"
  | "autorizado"
  | "erro_autorizacao"
  | "cancelado"
  | "denegado"
  | string;

export type FocusNfeDocument = {
  ref: string;
  status: FocusNfeStatus;
  statusCode?: string | null;
  mensagemSefaz?: string | null;
  accessKey: string | null;
  number: string | null;
  series: string | null;
  xmlPath: string | null;
  danfePath: string | null;
  cancellationAllowed: boolean | null;
  raw: Record<string, unknown>;
};

export type FocusCompanyCreateInput = {
  nome: string;
  nomeFantasia?: string;
  cnpj: string;
  inscricaoEstadual?: string | null;
  regimeTributario: 1 | 4;
  logradouro: string;
  numero: string;
  bairro: string;
  municipio: string;
  uf: string;
  cep: string;
  complemento?: string;
  email?: string;
  telefone?: string;
  arquivoCertificadoBase64: string;
  senhaCertificado: string;
  certificadoEspecifico?: boolean;
  habilitaNfe?: boolean;
  dryRun?: boolean;
};

export type FocusCompany = {
  id: string;
  cnpj: string;
  tokenHomologacao: string;
  tokenProducao: string;
  raw: Record<string, unknown>;
};

export type FocusClientResult<T> =
  | { ok: true; data: T; httpStatus: number }
  | { ok: false; code: string; message: string; httpStatus: number; ambiguous?: boolean; raw?: unknown };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function parseDocument(ref: string, body: Record<string, unknown>): FocusNfeDocument {
  const status = text(body.status) ?? "processando_autorizacao";
  const accessKey = normalizeNfeAccessKey(
    text(body.chave_nfe) ?? text(body.chave) ?? text(body.numero_protocolo),
  );
  const xmlPath = text(body.caminho_xml_nota_fiscal) ?? text(body.caminho_xml);
  const danfePath = text(body.caminho_danfe) ?? text(body.caminho_pdf);
  const mensagem =
    text(body.mensagem_sefaz)
    ?? text(body.mensagem)
    ?? text(asRecord(body.status_sefaz)?.mensagem)
    ?? null;
  const statusCode = text(body.status_sefaz) ?? text(body.codigo_status) ?? null;

  let cancellationAllowed: boolean | null = null;
  if (typeof body.cancelavel === "boolean") cancellationAllowed = body.cancelavel;
  else if (typeof body.permite_cancelamento === "boolean") {
    cancellationAllowed = body.permite_cancelamento;
  } else if (status === "autorizado") {
    // Provider did not state eligibility — leave null so callers consult again.
    cancellationAllowed = null;
  } else {
    cancellationAllowed = false;
  }

  return {
    ref,
    status,
    statusCode,
    mensagemSefaz: mensagem,
    accessKey,
    number: text(body.numero) ?? text(body.numero_nfe),
    series: text(body.serie),
    xmlPath,
    danfePath,
    cancellationAllowed,
    raw: body,
  };
}

export function createFocusNfeClient(options: {
  config: FocusNfeConfig;
  transport?: FocusHttpTransport;
}) {
  const transport = options.transport ?? defaultFocusTransport;
  const { config } = options;

  async function requestJson(input: {
    baseUrl: string;
    token: string;
    method: "GET" | "POST" | "PUT" | "DELETE";
    path: string;
    body?: unknown;
    query?: Record<string, string | undefined>;
  }): Promise<FocusClientResult<Record<string, unknown>>> {
    const url = new URL(input.path.replace(/^\//, ""), `${input.baseUrl}/`);
    if (input.query) {
      for (const [key, value] of Object.entries(input.query)) {
        if (value !== undefined) url.searchParams.set(key, value);
      }
    }

    let response: Awaited<ReturnType<FocusHttpTransport>>;
    try {
      response = await transport({
        method: input.method,
        url: url.toString(),
        headers: {
          Authorization: focusBasicAuthHeader(input.token),
          Accept: "application/json",
          ...(input.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: input.body !== undefined ? JSON.stringify(input.body) : undefined,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "falha de rede";
      return {
        ok: false,
        code: "FOCUS_REDE",
        message: `Não foi possível falar com a Focus NFe (${message}).`,
        httpStatus: 0,
        ambiguous: input.method === "POST",
      };
    }

    const rawText = await response.text();
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = { mensagem: rawText.slice(0, 500) };
      }
    }
    const record = asRecord(parsed) ?? {};

    if (response.status === 0 || response.status >= 500) {
      return {
        ok: false,
        code: "FOCUS_INDISPONIVEL",
        message: translateSefazMessage(text(record.mensagem) ?? rawText, String(response.status)),
        httpStatus: response.status,
        ambiguous: input.method === "POST",
        raw: record,
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        code: "FOCUS_NAO_AUTORIZADO",
        message: "Token Focus inválido para esta operação. Confira o token do emissor.",
        httpStatus: response.status,
        raw: record,
      };
    }

    if (response.status >= 400) {
      return {
        ok: false,
        code: text(record.codigo) ?? "FOCUS_ERRO",
        message: translateSefazMessage(
          text(record.mensagem) ?? text(record.message) ?? rawText,
          text(record.codigo),
        ),
        httpStatus: response.status,
        raw: record,
      };
    }

    return { ok: true, data: record, httpStatus: response.status };
  }

  return {
    async createCompany(input: FocusCompanyCreateInput): Promise<FocusClientResult<FocusCompany>> {
      if (!config.masterToken) {
        return {
          ok: false,
          code: "FOCUS_MASTER_AUSENTE",
          message:
            "Defina FOCUS_NFE_MASTER_TOKEN (token administrativo) para cadastrar o emissor. O token de emissão por CNPJ é outro e fica salvo por vendedor.",
          httpStatus: 0,
        };
      }

      const body = {
        nome: input.nome,
        nome_fantasia: input.nomeFantasia ?? input.nome,
        cnpj: input.cnpj,
        inscricao_estadual: input.inscricaoEstadual ?? undefined,
        regime_tributario: input.regimeTributario,
        logradouro: input.logradouro,
        numero: input.numero,
        bairro: input.bairro,
        municipio: input.municipio,
        uf: input.uf,
        cep: input.cep,
        complemento: input.complemento,
        email: input.email,
        telefone: input.telefone,
        arquivo_certificado_base64: input.arquivoCertificadoBase64,
        senha_certificado: input.senhaCertificado,
        certificado_especifico: input.certificadoEspecifico ?? true,
        habilita_nfe: input.habilitaNfe ?? true,
        habilita_nfce: false,
      };

      const result = await requestJson({
        baseUrl: config.companiesBaseUrl,
        token: config.masterToken,
        method: "POST",
        path: "/empresas",
        body,
        query: input.dryRun ? { dry_run: "1" } : undefined,
      });
      if (!result.ok) return result;

      const id = text(result.data.id);
      const tokenHomologacao = text(result.data.token_homologacao);
      const tokenProducao = text(result.data.token_producao);
      const cnpj = text(result.data.cnpj) ?? input.cnpj;
      if (!id || !tokenHomologacao || !tokenProducao) {
        return {
          ok: false,
          code: "FOCUS_EMPRESA_INCOMPLETA",
          message: "A Focus respondeu sem id ou tokens de emissão do emissor.",
          httpStatus: result.httpStatus,
          raw: result.data,
        };
      }

      return {
        ok: true,
        httpStatus: result.httpStatus,
        data: {
          id,
          cnpj,
          tokenHomologacao,
          tokenProducao,
          raw: result.data,
        },
      };
    },

    async updateCompanyCertificate(input: {
      companyId: string;
      arquivoCertificadoBase64: string;
      senhaCertificado: string;
      regimeTributario?: 1 | 4;
    }): Promise<FocusClientResult<Record<string, unknown>>> {
      if (!config.masterToken) {
        return {
          ok: false,
          code: "FOCUS_MASTER_AUSENTE",
          message: "Defina FOCUS_NFE_MASTER_TOKEN para atualizar o certificado do emissor.",
          httpStatus: 0,
        };
      }
      return requestJson({
        baseUrl: config.companiesBaseUrl,
        token: config.masterToken,
        method: "PUT",
        path: `/empresas/${encodeURIComponent(input.companyId)}`,
        body: {
          arquivo_certificado_base64: input.arquivoCertificadoBase64,
          senha_certificado: input.senhaCertificado,
          certificado_especifico: true,
          ...(input.regimeTributario ? { regime_tributario: input.regimeTributario } : {}),
        },
      });
    },

    async emitNfe(input: {
      emissionToken: string;
      ref: string;
      payload: Record<string, unknown>;
    }): Promise<FocusClientResult<FocusNfeDocument>> {
      const result = await requestJson({
        baseUrl: config.emissionBaseUrl,
        token: input.emissionToken,
        method: "POST",
        path: "/nfe",
        body: input.payload,
        query: { ref: input.ref },
      });
      if (!result.ok) return { ...result, ambiguous: result.ambiguous ?? false };
      return {
        ok: true,
        httpStatus: result.httpStatus,
        data: parseDocument(input.ref, result.data),
      };
    },

    async getNfe(input: {
      emissionToken: string;
      ref: string;
      completa?: boolean;
    }): Promise<FocusClientResult<FocusNfeDocument>> {
      const result = await requestJson({
        baseUrl: config.emissionBaseUrl,
        token: input.emissionToken,
        method: "GET",
        path: `/nfe/${encodeURIComponent(input.ref)}`,
        query: input.completa ? { completa: "1" } : undefined,
      });
      if (!result.ok) return result;
      return {
        ok: true,
        httpStatus: result.httpStatus,
        data: parseDocument(input.ref, result.data),
      };
    },

    async cancelNfe(input: {
      emissionToken: string;
      ref: string;
      justificativa: string;
    }): Promise<FocusClientResult<FocusNfeDocument>> {
      const result = await requestJson({
        baseUrl: config.emissionBaseUrl,
        token: input.emissionToken,
        method: "DELETE",
        path: `/nfe/${encodeURIComponent(input.ref)}`,
        body: { justificativa: input.justificativa },
      });
      if (!result.ok) return result;
      return {
        ok: true,
        httpStatus: result.httpStatus,
        data: parseDocument(input.ref, result.data),
      };
    },

    /**
     * Download XML/DANFE from a Focus path/URL.
     * Rejects non-Focus origins and never forwards Basic credentials on redirects.
     */
    async downloadFile(input: {
      emissionToken: string;
      pathOrUrl: string;
      maxBytes?: number;
    }): Promise<FocusClientResult<{ bytes: Buffer; contentType: string | null }>> {
      const maxBytes = input.maxBytes ?? 5_000_000;
      let absolute: string;
      if (/^https?:\/\//i.test(input.pathOrUrl)) {
        absolute = input.pathOrUrl;
      } else {
        absolute = new URL(
          input.pathOrUrl.replace(/^\//, ""),
          `${config.emissionBaseUrl}/`,
        ).toString();
      }

      if (!isFocusDownloadOrigin(absolute, config)) {
        return {
          ok: false,
          code: "FOCUS_ORIGEM_INVALIDA",
          message: "O link de download não pertence à Focus NFe.",
          httpStatus: 0,
        };
      }

      let response: Awaited<ReturnType<FocusHttpTransport>>;
      try {
        response = await transport({
          method: "GET",
          url: absolute,
          headers: {
            Authorization: focusBasicAuthHeader(input.emissionToken),
            Accept: "*/*",
          },
          // Manual redirect: never send Authorization to an untrusted Location.
          redirect: "manual",
        });
      } catch (error) {
        return {
          ok: false,
          code: "FOCUS_REDE",
          message: error instanceof Error ? error.message : "Falha de rede no download.",
          httpStatus: 0,
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return {
            ok: false,
            code: "FOCUS_REDIRECT",
            message: "Download redirecionou sem Location.",
            httpStatus: response.status,
          };
        }
        const next = new URL(location, absolute).toString();
        if (!isFocusDownloadOrigin(next, config)) {
          return {
            ok: false,
            code: "FOCUS_REDIRECT_NAO_CONFIAVEL",
            message: "Download redirecionou para origem não permitida; credenciais não foram reenviadas.",
            httpStatus: response.status,
          };
        }
        // Re-request only to allowed Focus hosts, still with auth (same trust boundary).
        response = await transport({
          method: "GET",
          url: next,
          headers: {
            Authorization: focusBasicAuthHeader(input.emissionToken),
            Accept: "*/*",
          },
          redirect: "manual",
        });
      }

      if (response.status >= 400) {
        return {
          ok: false,
          code: "FOCUS_DOWNLOAD",
          message: "Não foi possível baixar o arquivo na Focus.",
          httpStatus: response.status,
        };
      }

      const raw = await response.arrayBuffer();
      const buffer = Buffer.isBuffer(raw) ? raw : Buffer.from(new Uint8Array(raw));
      if (buffer.byteLength > maxBytes) {
        return {
          ok: false,
          code: "FOCUS_ARQUIVO_GRANDE",
          message: `Arquivo excede o limite de ${maxBytes} bytes.`,
          httpStatus: response.status,
        };
      }

      return {
        ok: true,
        httpStatus: response.status,
        data: {
          bytes: buffer,
          contentType: response.headers.get("content-type"),
        },
      };
    },

    mapDocumentStatus(doc: FocusNfeDocument): "pending" | "authorized" | "rejected" | "cancelled" {
      switch (doc.status) {
        case "autorizado":
          return "authorized";
        case "cancelado":
          return "cancelled";
        case "erro_autorizacao":
        case "denegado":
          return "rejected";
        case "processando_autorizacao":
        default:
          return "pending";
      }
    },
  };
}

export type FocusNfeClient = ReturnType<typeof createFocusNfeClient>;

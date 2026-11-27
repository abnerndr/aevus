import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const MAX_BYTES = 5 * 1024 * 1024;
const DEADLINE_MS = 10_000;
const MAX_REDIRECTS = 3;
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export type SafeMediaResult =
  | { ok: true; bytes: Buffer; contentType: string }
  | { ok: false; code: string; message: string };

function isPrivateOrLocalIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return true;
  if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }
  // IPv4-mapped IPv6
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateOrLocalIp(mapped[1]);

  const parts = normalized.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

function hostnameLooksUnsafe(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host === "metadata.google.internal") return true;
  if (isIP(host) && isPrivateOrLocalIp(host)) return true;
  return false;
}

async function assertHostSafe(hostname: string): Promise<SafeMediaResult | null> {
  if (hostnameLooksUnsafe(hostname)) {
    return {
      ok: false,
      code: "SHOPEE_MEDIA_URL_BLOQUEADA",
      message: "A URL da imagem aponta para um host privado ou local e foi bloqueada (SSRF).",
    };
  }
  if (isIP(hostname)) return null;

  let records: Array<{ address: string }>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    return {
      ok: false,
      code: "SHOPEE_MEDIA_DNS",
      message: "Não foi possível resolver o host da imagem.",
    };
  }
  if (records.length === 0) {
    return {
      ok: false,
      code: "SHOPEE_MEDIA_DNS",
      message: "O host da imagem não resolveu para nenhum endereço.",
    };
  }
  for (const record of records) {
    if (isPrivateOrLocalIp(record.address)) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_URL_BLOQUEADA",
        message: "A URL da imagem resolve para IP privado/loopback/link-local e foi bloqueada (SSRF).",
      };
    }
  }
  return null;
}

function parseHttpsUrl(raw: string): URL | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    // Prefer HTTPS; allow http only for local fixtures in tests via transport injection.
    return url;
  } catch {
    return null;
  }
}

/**
 * Fetches seller media with SSRF guards: reject private/loopback/link-local,
 * re-validate redirects, enforce size/type/deadline.
 */
export async function fetchSafeMediaBytes(
  rawUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    maxBytes?: number;
    deadlineMs?: number;
  },
): Promise<SafeMediaResult> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const maxBytes = options?.maxBytes ?? MAX_BYTES;
  const deadlineMs = options?.deadlineMs ?? DEADLINE_MS;
  const deadline = Date.now() + deadlineMs;

  let current = parseHttpsUrl(rawUrl);
  if (!current) {
    return {
      ok: false,
      code: "SHOPEE_MEDIA_URL_INVALIDA",
      message: "Informe uma URL http(s) válida para a imagem.",
    };
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (Date.now() > deadline) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_TIMEOUT",
        message: "O download da imagem excedeu o tempo limite.",
      };
    }

    const hostCheck = await assertHostSafe(current.hostname);
    if (hostCheck) return hostCheck;

    const remaining = Math.max(1, deadline - Date.now());
    let response: Response;
    try {
      response = await fetchImpl(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(remaining),
      });
    } catch {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_REDE",
        message: "Não foi possível baixar a imagem do endereço informado.",
      };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        return {
          ok: false,
          code: "SHOPEE_MEDIA_REDIRECT",
          message: "Redirect da imagem sem Location — download abortado.",
        };
      }
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        return {
          ok: false,
          code: "SHOPEE_MEDIA_REDIRECT",
          message: "Redirect da imagem com Location inválida.",
        };
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        return {
          ok: false,
          code: "SHOPEE_MEDIA_REDIRECT",
          message: "Redirect da imagem usou protocolo não permitido.",
        };
      }
      current = next;
      continue;
    }

    if (response.status < 200 || response.status >= 300) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_HTTP",
        message: `Falha ao baixar imagem (HTTP ${response.status}).`,
      };
    }

    const contentType = (response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (contentType && !ALLOWED_TYPES.has(contentType)) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_TIPO",
        message: `Tipo de imagem não suportado (${contentType || "desconhecido"}). Use JPEG, PNG, WEBP ou GIF.`,
      };
    }

    const contentLength = Number(response.headers.get("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_TAMANHO",
        message: `A imagem excede o limite de ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      };
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_TAMANHO",
        message: `A imagem excede o limite de ${Math.floor(maxBytes / (1024 * 1024))} MB.`,
      };
    }
    if (buffer.byteLength === 0) {
      return {
        ok: false,
        code: "SHOPEE_MEDIA_VAZIA",
        message: "A imagem baixada está vazia.",
      };
    }

    return {
      ok: true,
      bytes: buffer,
      contentType: contentType || "image/jpeg",
    };
  }

  return {
    ok: false,
    code: "SHOPEE_MEDIA_REDIRECT",
    message: "Muitos redirects ao baixar a imagem — download abortado.",
  };
}

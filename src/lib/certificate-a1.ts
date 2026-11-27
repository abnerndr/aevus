import "server-only";

import forge from "node-forge";

import { isValidCnpj, normalizeCnpj } from "@/lib/cnpj";

export const maxCertificateA1Bytes = 1_000_000;

export type CertificateA1Metadata = {
  structuralOk: true;
  trustChainValidated: false;
  validFrom: Date;
  validTo: Date;
  subjectCnpj: string | null;
  matchesProfileCnpj: boolean | null;
};

export type CertificateA1ErrorCode =
  | "ARQUIVO_GRANDE"
  | "ARQUIVO_INVALIDO"
  | "SENHA_INVALIDA"
  | "CHAVE_AUSENTE"
  | "CERTIFICADO_AUSENTE"
  | "CERTIFICADO_VENCIDO"
  | "CERTIFICADO_AINDA_NAO_VALIDO"
  | "CNPJ_DIVERGENTE";

export class CertificateA1Error extends Error {
  constructor(
    public readonly code: CertificateA1ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "CertificateA1Error";
  }
}

function extractSubjectCnpj(cert: forge.pki.Certificate): string | null {
  const subject = cert.subject.attributes
    .map((attribute) => String(attribute.value ?? ""))
    .join(" ");
  const candidates = subject.match(/[0-9A-Za-z]{14}/g) ?? [];
  for (const candidate of candidates) {
    const normalized = normalizeCnpj(candidate);
    if (isValidCnpj(normalized)) return normalized;
  }

  const labeled = subject.match(/CNPJ[:\s]*([0-9A-Za-z.\/\-]{14,18})/i);
  if (labeled?.[1] && isValidCnpj(labeled[1])) return normalizeCnpj(labeled[1]);
  return null;
}

export function validatePkcs12A1(
  bytes: Buffer,
  password: string,
  { expectedCnpj }: { expectedCnpj?: string } = {},
): CertificateA1Metadata {
  if (bytes.length === 0 || bytes.length > maxCertificateA1Bytes) {
    throw new CertificateA1Error(
      "ARQUIVO_GRANDE",
      "O certificado A1 precisa ter no máximo 1 MB.",
    );
  }

  let asn1: forge.asn1.Asn1;
  try {
    asn1 = forge.asn1.fromDer(bytes.toString("binary"));
  } catch {
    throw new CertificateA1Error(
      "ARQUIVO_INVALIDO",
      "O arquivo não é um PKCS#12 (A1) válido. Envie um .pfx ou .p12.",
    );
  }

  let pkcs12: forge.pkcs12.Pkcs12Pfx;
  try {
    pkcs12 = forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch (error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    if (message.includes("invalid password") || message.includes("mac") || message.includes("password")) {
      throw new CertificateA1Error(
        "SENHA_INVALIDA",
        "A senha do certificado A1 está incorreta.",
      );
    }
    throw new CertificateA1Error(
      "ARQUIVO_INVALIDO",
      "Não foi possível abrir o PKCS#12. Confira o arquivo e a senha.",
    );
  }

  const keyBags = [
    ...pkcs12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] ?? [],
    ...pkcs12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? [],
  ];
  const certBags = pkcs12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];

  if (keyBags.length === 0 || !keyBags.some((bag) => bag.key)) {
    throw new CertificateA1Error(
      "CHAVE_AUSENTE",
      "O PKCS#12 não contém uma chave privada utilizável.",
    );
  }

  const certificate = certBags.find((bag) => bag.cert)?.cert;
  if (!certificate) {
    throw new CertificateA1Error(
      "CERTIFICADO_AUSENTE",
      "O PKCS#12 não contém um certificado digital.",
    );
  }

  const validFrom = certificate.validity.notBefore;
  const validTo = certificate.validity.notAfter;
  const now = new Date();
  if (validTo.getTime() < now.getTime()) {
    throw new CertificateA1Error(
      "CERTIFICADO_VENCIDO",
      "O certificado A1 está vencido.",
    );
  }
  if (validFrom.getTime() > now.getTime()) {
    throw new CertificateA1Error(
      "CERTIFICADO_AINDA_NAO_VALIDO",
      "O certificado A1 ainda não está válido.",
    );
  }

  const subjectCnpj = extractSubjectCnpj(certificate);
  const expected = expectedCnpj ? normalizeCnpj(expectedCnpj) : null;

  return {
    structuralOk: true,
    trustChainValidated: false,
    validFrom,
    validTo,
    subjectCnpj,
    matchesProfileCnpj: expected && subjectCnpj ? subjectCnpj === expected : null,
  };
}

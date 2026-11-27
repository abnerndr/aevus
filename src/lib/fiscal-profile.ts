import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { fiscalProfiles } from "@/db/schema";
import { CertificateA1Error, validatePkcs12A1 } from "@/lib/certificate-a1";
import { getCredentialCipher } from "@/lib/credential-crypto";
import {
  emptyFiscalCertificate,
  trustChainNote,
  type FiscalProfileInput,
  type FiscalProfilePublic,
  type CertificateUploadInput,
} from "@/schemas/fiscal-profile";

function decodePfxBase64(value: string) {
  const normalized = value.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
    throw new CertificateA1Error(
      "ARQUIVO_INVALIDO",
      "O conteúdo do certificado A1 está corrompido.",
    );
  }
  const bytes = Buffer.from(normalized, "base64");
  if (bytes.length === 0) {
    throw new CertificateA1Error(
      "ARQUIVO_INVALIDO",
      "O conteúdo do certificado A1 está corrompido.",
    );
  }
  return bytes;
}

async function readCertificatePublic(
  ownerId: string,
  profileCnpj: string,
  certificateA1Enc: string | null,
  certificatePasswordEnc: string | null,
): Promise<FiscalProfilePublic["certificate"]> {
  if (!certificateA1Enc || !certificatePasswordEnc) return emptyFiscalCertificate;

  try {
    const cipher = getCredentialCipher();
    const bytes = cipher.decrypt(certificateA1Enc);
    const password = cipher.decrypt(certificatePasswordEnc).toString("utf8");
    const metadata = validatePkcs12A1(bytes, password, { expectedCnpj: profileCnpj });
    return {
      present: true,
      validFrom: metadata.validFrom.toISOString(),
      validTo: metadata.validTo.toISOString(),
      subjectCnpj: metadata.subjectCnpj,
      matchesProfileCnpj: metadata.matchesProfileCnpj,
      structuralValidation: "ok",
      trustChainValidated: false,
      trustChainNote,
    };
  } catch {
    console.error("Falha ao inspecionar certificado A1 do perfil fiscal.", { ownerId });
    return {
      present: true,
      validFrom: null,
      validTo: null,
      subjectCnpj: null,
      matchesProfileCnpj: null,
      structuralValidation: "inspection_failed",
      trustChainValidated: false,
      trustChainNote,
    };
  }
}

function toPublic(
  row: typeof fiscalProfiles.$inferSelect,
  certificate: FiscalProfilePublic["certificate"],
): FiscalProfilePublic {
  return {
    taxRegime: row.taxRegime,
    cnpj: row.cnpj,
    razaoSocial: row.razaoSocial,
    ie: row.ie,
    crt: row.crt,
    defaultCfop: row.defaultCfop,
    defaultCsosn: row.defaultCsosn as FiscalProfileInput["defaultCsosn"],
    address: row.address,
    certificate,
  };
}

export async function getFiscalProfile(ownerId: string): Promise<FiscalProfilePublic | null> {
  const [row] = await getDb()
    .select()
    .from(fiscalProfiles)
    .where(eq(fiscalProfiles.ownerId, ownerId))
    .limit(1);

  if (!row) return null;

  const certificate = await readCertificatePublic(
    ownerId,
    row.cnpj,
    row.certificateA1Enc,
    row.certificatePasswordEnc,
  );
  return toPublic(row, certificate);
}

export async function saveFiscalProfile(
  ownerId: string,
  profile: FiscalProfileInput,
  certificate?: CertificateUploadInput,
): Promise<FiscalProfilePublic> {
  let certificateA1Enc: string | null | undefined;
  let certificatePasswordEnc: string | null | undefined;
  let uploadedMeta: FiscalProfilePublic["certificate"] | undefined;

  if (certificate) {
    const bytes = decodePfxBase64(certificate.pfxBase64);
    const metadata = validatePkcs12A1(bytes, certificate.password, { expectedCnpj: profile.cnpj });
    if (metadata.matchesProfileCnpj === false) {
      throw new CertificateA1Error(
        "CNPJ_DIVERGENTE",
        "O CNPJ do certificado A1 não confere com o CNPJ do perfil fiscal. Envie um certificado emitido para o mesmo CNPJ cadastrado.",
      );
    }
    const cipher = getCredentialCipher();
    certificateA1Enc = cipher.encrypt(bytes);
    certificatePasswordEnc = cipher.encrypt(certificate.password);
    uploadedMeta = {
      present: true,
      validFrom: metadata.validFrom.toISOString(),
      validTo: metadata.validTo.toISOString(),
      subjectCnpj: metadata.subjectCnpj,
      matchesProfileCnpj: metadata.matchesProfileCnpj,
      structuralValidation: "ok",
      trustChainValidated: false,
      trustChainNote,
    };
  }

  const values = {
    ownerId,
    cnpj: profile.cnpj,
    razaoSocial: profile.razaoSocial,
    ie: profile.ie,
    taxRegime: profile.taxRegime,
    crt: profile.crt,
    defaultCfop: profile.defaultCfop,
    defaultCsosn: profile.defaultCsosn,
    address: profile.address,
    ...(certificate
      ? { certificateA1Enc: certificateA1Enc!, certificatePasswordEnc: certificatePasswordEnc! }
      : {}),
    updatedAt: new Date(),
  };

  const [saved] = await getDb()
    .insert(fiscalProfiles)
    .values({
      ...values,
      certificateA1Enc: certificateA1Enc ?? null,
      certificatePasswordEnc: certificatePasswordEnc ?? null,
    })
    .onConflictDoUpdate({
      target: fiscalProfiles.ownerId,
      set: {
        cnpj: values.cnpj,
        razaoSocial: values.razaoSocial,
        ie: values.ie,
        taxRegime: values.taxRegime,
        crt: values.crt,
        defaultCfop: values.defaultCfop,
        defaultCsosn: values.defaultCsosn,
        address: values.address,
        updatedAt: values.updatedAt,
        ...(certificate
          ? {
              certificateA1Enc: certificateA1Enc!,
              certificatePasswordEnc: certificatePasswordEnc!,
            }
          : {}),
      },
    })
    .returning();

  const certificatePublic = uploadedMeta
    ?? await readCertificatePublic(
      ownerId,
      saved.cnpj,
      saved.certificateA1Enc,
      saved.certificatePasswordEnc,
    );

  return toPublic(saved, certificatePublic);
}

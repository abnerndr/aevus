import "server-only";

import { eq } from "drizzle-orm";

import { getDb } from "@/db/client";
import { fiscalProfiles, focusIssuers } from "@/db/schema";
import {
  createFocusNfeClient,
  loadFocusNfeConfig,
  type FocusEnvironment,
  type FocusHttpTransport,
  type FocusNfeClient,
} from "@/integrations/focus-nfe";
import { getCredentialCipher } from "@/lib/credential-crypto";
import { normalizeCnpj } from "@/lib/cnpj";

export type FocusIssuerRecord = {
  ownerId: string;
  focusCompanyId: string;
  cnpj: string;
  environment: FocusEnvironment;
};

export type EnsureIssuerFailure = {
  ok: false;
  code: string;
  message: string;
};

export type EnsureIssuerSuccess = {
  ok: true;
  issuer: FocusIssuerRecord;
  emissionToken: string;
};

function decryptCertificate(row: typeof fiscalProfiles.$inferSelect) {
  if (!row.certificateA1Enc || !row.certificatePasswordEnc) {
    return null;
  }
  const cipher = getCredentialCipher();
  const bytes = cipher.decrypt(row.certificateA1Enc);
  const password = cipher.decrypt(row.certificatePasswordEnc).toString("utf8");
  return {
    pfxBase64: bytes.toString("base64"),
    password,
  };
}

/**
 * Ensure the owner has a Focus issuer for the configured environment.
 * Master token provisions/updates companies; emission tokens are stored per owner/CNPJ.
 * Never uses one issuer emission token for another CNPJ.
 */
export async function ensureFocusIssuer(input: {
  ownerId: string;
  client?: FocusNfeClient;
  transport?: FocusHttpTransport;
  /** When set, bind an already-created Focus company (manual / existing issuer flow). */
  existing?: {
    focusCompanyId: string;
    emissionToken: string;
    cnpj: string;
  };
}): Promise<EnsureIssuerSuccess | EnsureIssuerFailure> {
  const config = loadFocusNfeConfig();
  const client = input.client ?? createFocusNfeClient({ config, transport: input.transport });
  const cipher = getCredentialCipher();

  if (input.existing) {
    const cnpj = normalizeCnpj(input.existing.cnpj);
    await getDb()
      .insert(focusIssuers)
      .values({
        ownerId: input.ownerId,
        focusCompanyId: input.existing.focusCompanyId,
        cnpj,
        environment: config.environment,
        emissionTokenEnc: cipher.encrypt(input.existing.emissionToken),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: focusIssuers.ownerId,
        set: {
          focusCompanyId: input.existing.focusCompanyId,
          cnpj,
          environment: config.environment,
          emissionTokenEnc: cipher.encrypt(input.existing.emissionToken),
          updatedAt: new Date(),
        },
      });

    return {
      ok: true,
      emissionToken: input.existing.emissionToken,
      issuer: {
        ownerId: input.ownerId,
        focusCompanyId: input.existing.focusCompanyId,
        cnpj,
        environment: config.environment,
      },
    };
  }

  const [existing] = await getDb()
    .select()
    .from(focusIssuers)
    .where(eq(focusIssuers.ownerId, input.ownerId))
    .limit(1);

  const [profile] = await getDb()
    .select()
    .from(fiscalProfiles)
    .where(eq(fiscalProfiles.ownerId, input.ownerId))
    .limit(1);

  if (!profile) {
    return {
      ok: false,
      code: "PERFIL_FISCAL_AUSENTE",
      message: "Cadastre o perfil fiscal e o certificado A1 em Configurações antes de emitir.",
    };
  }

  const cert = decryptCertificate(profile);
  if (!cert) {
    return {
      ok: false,
      code: "CERTIFICADO_AUSENTE",
      message: "Envie o certificado A1 em Configurações fiscais antes de emitir.",
    };
  }

  const profileCnpj = normalizeCnpj(profile.cnpj);

  if (
    existing
    && existing.cnpj === profileCnpj
    && existing.environment === config.environment
  ) {
    const needsCertRefresh = profile.updatedAt.getTime() > existing.updatedAt.getTime();
    if (needsCertRefresh) {
      const refreshed = await client.updateCompanyCertificate({
        companyId: existing.focusCompanyId,
        arquivoCertificadoBase64: cert.pfxBase64,
        senhaCertificado: cert.password,
        regimeTributario: profile.crt === 4 ? 4 : 1,
      });
      if (!refreshed.ok) {
        return {
          ok: false,
          code: refreshed.code,
          message:
            refreshed.message
            || "Não foi possível atualizar o certificado A1 na Focus. Corrija o certificado e tente de novo.",
        };
      }
      await getDb()
        .update(focusIssuers)
        .set({ updatedAt: new Date() })
        .where(eq(focusIssuers.ownerId, input.ownerId));
    }

    const emissionToken = cipher.decrypt(existing.emissionTokenEnc).toString("utf8");
    return {
      ok: true,
      emissionToken,
      issuer: {
        ownerId: existing.ownerId,
        focusCompanyId: existing.focusCompanyId,
        cnpj: existing.cnpj,
        environment: existing.environment as FocusEnvironment,
      },
    };
  }

  const created = await client.createCompany({
    nome: profile.razaoSocial,
    cnpj: profileCnpj,
    inscricaoEstadual: profile.ie,
    regimeTributario: profile.crt === 4 ? 4 : 1,
    logradouro: profile.address.street,
    numero: profile.address.number,
    bairro: profile.address.neighborhood,
    municipio: profile.address.city,
    uf: profile.address.state,
    cep: profile.address.postalCode,
    complemento: profile.address.complement,
    arquivoCertificadoBase64: cert.pfxBase64,
    senhaCertificado: cert.password,
    certificadoEspecifico: true,
    habilitaNfe: true,
  });

  if (!created.ok) {
    return {
      ok: false,
      code: created.code,
      message: created.message,
    };
  }

  const emissionToken =
    config.environment === "producao"
      ? created.data.tokenProducao
      : created.data.tokenHomologacao;

  await getDb()
    .insert(focusIssuers)
    .values({
      ownerId: input.ownerId,
      focusCompanyId: created.data.id,
      cnpj: profileCnpj,
      environment: config.environment,
      emissionTokenEnc: cipher.encrypt(emissionToken),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: focusIssuers.ownerId,
      set: {
        focusCompanyId: created.data.id,
        cnpj: profileCnpj,
        environment: config.environment,
        emissionTokenEnc: cipher.encrypt(emissionToken),
        updatedAt: new Date(),
      },
    });

  return {
    ok: true,
    emissionToken,
    issuer: {
      ownerId: input.ownerId,
      focusCompanyId: created.data.id,
      cnpj: profileCnpj,
      environment: config.environment,
    },
  };
}

export async function loadFocusEmissionToken(ownerId: string): Promise<string | null> {
  const [row] = await getDb()
    .select()
    .from(focusIssuers)
    .where(eq(focusIssuers.ownerId, ownerId))
    .limit(1);
  if (!row) return null;
  return getCredentialCipher().decrypt(row.emissionTokenEnc).toString("utf8");
}

export async function getFocusIssuer(ownerId: string): Promise<FocusIssuerRecord | null> {
  const [row] = await getDb()
    .select()
    .from(focusIssuers)
    .where(eq(focusIssuers.ownerId, ownerId))
    .limit(1);
  if (!row) return null;
  return {
    ownerId: row.ownerId,
    focusCompanyId: row.focusCompanyId,
    cnpj: row.cnpj,
    environment: row.environment as FocusEnvironment,
  };
}

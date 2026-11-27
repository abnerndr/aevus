import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const encrypt = vi.fn((value: string | Buffer) =>
  `v1.enc.${Buffer.isBuffer(value) ? value.toString("base64url") : Buffer.from(value).toString("base64url")}`,
);
const decrypt = vi.fn();

vi.mock("@/lib/credential-crypto", () => ({
  getCredentialCipher: () => ({ encrypt, decrypt }),
}));

const insertReturning = vi.fn();
const selectLimit = vi.fn();

vi.mock("@/db/client", () => ({
  getDb: () => ({
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: () => ({
          returning: insertReturning,
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: selectLimit,
        }),
      }),
    }),
  }),
}));

import { buildPkcs12Fixture } from "@/testing/pkcs12-fixture";

import { CertificateA1Error } from "./certificate-a1";
import { getFiscalProfile, saveFiscalProfile } from "./fiscal-profile";

const profile = {
  taxRegime: "MEI" as const,
  cnpj: "12ABC34501DE35",
  razaoSocial: "Comércio MEI",
  ie: "ISENTO",
  crt: 4 as const,
  defaultCfop: "5102",
  defaultCsosn: "102" as const,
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

describe("saveFiscalProfile certificate CNPJ gate", () => {
  beforeEach(() => {
    insertReturning.mockReset();
    selectLimit.mockReset();
    encrypt.mockClear();
    decrypt.mockReset();
  });

  it("rejects upload when A1 subject CNPJ differs from profile (fail-closed)", async () => {
    const pfx = buildPkcs12Fixture({ password: "senha", cnpj: "11222333000181" });

    await expect(
      saveFiscalProfile("owner-1", profile, {
        pfxBase64: pfx.toString("base64"),
        password: "senha",
      }),
    ).rejects.toMatchObject({
      name: "CertificateA1Error",
      code: "CNPJ_DIVERGENTE",
      message: expect.stringMatching(/CNPJ.*não confere|mesmo CNPJ/i),
    });

    expect(insertReturning).not.toHaveBeenCalled();
    expect(encrypt).not.toHaveBeenCalled();
  });
});

describe("getFiscalProfile certificate inspection", () => {
  beforeEach(() => {
    selectLimit.mockReset();
    decrypt.mockReset();
  });

  it("marks structuralValidation as inspection_failed when decrypt/revalidate throws", async () => {
    selectLimit.mockResolvedValue([
      {
        ownerId: "owner-1",
        taxRegime: "MEI",
        cnpj: "11222333000181",
        razaoSocial: "Loja",
        ie: null,
        crt: 4,
        defaultCfop: "5102",
        defaultCsosn: "102",
        address: profile.address,
        certificateA1Enc: "v1.a.b.c",
        certificatePasswordEnc: "v1.d.e.f",
      },
    ]);
    decrypt.mockImplementation(() => {
      throw new Error("ciphertext inválido");
    });

    const result = await getFiscalProfile("owner-1");
    expect(result).not.toBeNull();
    expect(result!.certificate).toMatchObject({
      present: true,
      structuralValidation: "inspection_failed",
      matchesProfileCnpj: null,
      subjectCnpj: null,
    });
  });
});

describe("CertificateA1Error CNPJ_DIVERGENTE code", () => {
  it("is a CertificateA1Error subclass with the expected code", () => {
    const error = new CertificateA1Error(
      "CNPJ_DIVERGENTE",
      "O CNPJ do certificado A1 não confere com o CNPJ do perfil fiscal.",
    );
    expect(error).toBeInstanceOf(CertificateA1Error);
    expect(error.code).toBe("CNPJ_DIVERGENTE");
  });
});

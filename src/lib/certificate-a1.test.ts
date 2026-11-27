import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { buildPkcs12Fixture } from "@/testing/pkcs12-fixture";

import { CertificateA1Error, validatePkcs12A1 } from "./certificate-a1";

describe("PKCS#12 A1 structural validation", () => {
  it("accepts a valid PKCS#12 with password, private key and certificate", () => {
    const pfx = buildPkcs12Fixture();
    const result = validatePkcs12A1(pfx, "senha-a1-teste", { expectedCnpj: "11222333000181" });
    expect(result.validFrom).toBeInstanceOf(Date);
    expect(result.validTo).toBeInstanceOf(Date);
    expect(result.subjectCnpj).toBe("11222333000181");
    expect(result.matchesProfileCnpj).toBe(true);
    expect(result.structuralOk).toBe(true);
    expect(result.trustChainValidated).toBe(false);
  });

  it("rejects a wrong password with a Portuguese structural message", () => {
    const pfx = buildPkcs12Fixture();
    expect(() => validatePkcs12A1(pfx, "errada")).toThrow(CertificateA1Error);
    try {
      validatePkcs12A1(pfx, "errada");
    } catch (error) {
      expect(error).toBeInstanceOf(CertificateA1Error);
      expect((error as CertificateA1Error).code).toBe("SENHA_INVALIDA");
      expect((error as CertificateA1Error).message).toMatch(/senha/i);
    }
  });

  it("rejects malformed bytes", () => {
    expect(() => validatePkcs12A1(Buffer.from("nao-e-pkcs12"), "senha")).toThrow(CertificateA1Error);
    try {
      validatePkcs12A1(Buffer.from("nao-e-pkcs12"), "senha");
    } catch (error) {
      expect((error as CertificateA1Error).code).toBe("ARQUIVO_INVALIDO");
    }
  });

  it("rejects oversized files", () => {
    const huge = Buffer.alloc(1_000_001, 1);
    expect(() => validatePkcs12A1(huge, "senha")).toThrow(/tamanho|grande|1\s*MB/i);
  });

  it("rejects expired certificates", () => {
    const pfx = buildPkcs12Fixture({
      notBefore: new Date(Date.now() - 86_400_000 * 10),
      notAfter: new Date(Date.now() - 86_400_000),
    });
    expect(() => validatePkcs12A1(pfx, "senha-a1-teste")).toThrow(/vencid/i);
  });

  it("reports matchesProfileCnpj false when subject CNPJ differs from profile", () => {
    const pfx = buildPkcs12Fixture({ cnpj: "11222333000181" });
    const result = validatePkcs12A1(pfx, "senha-a1-teste", { expectedCnpj: "12ABC34501DE35" });
    expect(result.subjectCnpj).toBe("11222333000181");
    expect(result.matchesProfileCnpj).toBe(false);
  });
});

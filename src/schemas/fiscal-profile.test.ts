import { describe, expect, it } from "vitest";

import {
  crtForRegime,
  defaultsForRegime,
  fiscalProfileFormSchema,
  fiscalProfileSchema,
} from "./fiscal-profile";

const address = {
  street: "Rua das Flores",
  number: "100",
  neighborhood: "Centro",
  city: "São Paulo",
  state: "SP",
  postalCode: "01001000",
  municipalityCode: "3550308",
};

describe("fiscal profile schemas", () => {
  it("maps MEI to CRT 4 and Simples Nacional to CRT 1", () => {
    expect(crtForRegime("MEI")).toBe(4);
    expect(crtForRegime("SIMPLES_NACIONAL")).toBe(1);
  });

  it("provides distinct CSOSN defaults per regime", () => {
    expect(defaultsForRegime("MEI").defaultCsosn).toBe("102");
    expect(defaultsForRegime("SIMPLES_NACIONAL").defaultCsosn).toBe("101");
  });

  it("accepts alphanumeric CNPJ and derives CRT from the regime", () => {
    const parsed = fiscalProfileSchema.safeParse({
      taxRegime: "MEI",
      cnpj: "12.ABC.345/01DE-35",
      razaoSocial: "Comércio MEI",
      ie: "ISENTO",
      defaultCfop: "5102",
      defaultCsosn: "102",
      address,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.cnpj).toBe("12ABC34501DE35");
      expect(parsed.data.crt).toBe(4);
    }
  });

  it("rejects numeric-only CNPJ regex traps by accepting letters", () => {
    const parsed = fiscalProfileSchema.safeParse({
      taxRegime: "SIMPLES_NACIONAL",
      cnpj: "12ABC34501DE35",
      razaoSocial: "Empresa Simples",
      ie: null,
      defaultCfop: "5102",
      defaultCsosn: "101",
      address,
    });
    expect(parsed.success).toBe(true);
  });

  it("requires IBGE municipality code with 7 digits", () => {
    const parsed = fiscalProfileSchema.safeParse({
      taxRegime: "MEI",
      cnpj: "11222333000181",
      razaoSocial: "Loja",
      ie: null,
      defaultCfop: "5102",
      defaultCsosn: "102",
      address: { ...address, municipalityCode: "355" },
    });
    expect(parsed.success).toBe(false);
  });

  it("transforms the form payload into the API shape", () => {
    const parsed = fiscalProfileFormSchema.safeParse({
      taxRegime: "SIMPLES_NACIONAL",
      cnpj: "11.222.333/0001-81",
      razaoSocial: "  Empresa LTDA  ",
      ie: "",
      defaultCfop: "5102",
      defaultCsosn: "500",
      street: "Rua A",
      number: "10",
      neighborhood: "Bairro",
      city: "Campinas",
      state: "sp",
      postalCode: "13010-100",
      municipalityCode: "3509502",
      complement: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({
        taxRegime: "SIMPLES_NACIONAL",
        cnpj: "11222333000181",
        razaoSocial: "Empresa LTDA",
        ie: null,
        crt: 1,
        defaultCsosn: "500",
        address: {
          state: "SP",
          postalCode: "13010100",
          municipalityCode: "3509502",
        },
      });
      expect(parsed.data.address).not.toHaveProperty("complement");
    }
  });
});

import { describe, expect, it } from "vitest";

import { isValidCnpj, normalizeCnpj } from "./cnpj";

describe("CNPJ alphanumeric DV (ASCII-48)", () => {
  it("accepts the official alphanumeric sample 12.ABC.345/01DE-35", () => {
    expect(normalizeCnpj("12.ABC.345/01DE-35")).toBe("12ABC34501DE35");
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12abc34501de35")).toBe(true);
  });

  it("accepts a classic numeric CNPJ with punctuation", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(normalizeCnpj("11.222.333/0001-81")).toBe("11222333000181");
  });

  it("rejects wrong check digits and non-14-character values", () => {
    expect(isValidCnpj("12ABC34501DE00")).toBe(false);
    expect(isValidCnpj("11222333000180")).toBe(false);
    expect(isValidCnpj("123")).toBe(false);
    expect(isValidCnpj("12ABC34501DE3!")).toBe(false);
  });

  it("accepts the first official alphanumeric issuance sample", () => {
    expect(isValidCnpj("00.000.000/E08G-12")).toBe(true);
  });
});

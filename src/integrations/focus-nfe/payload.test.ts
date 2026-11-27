import { describe, expect, it } from "vitest";

import { buildFocusNfePayload } from "./payload";
import { normalizeNfeAccessKey } from "./access-key";
import { translateSefazMessage } from "./sefaz-errors";

const issuer = {
  cnpj: "11222333000181",
  razaoSocial: "Comércio MEI",
  ie: "ISENTO",
  crt: 4 as const,
  address: {
    street: "Rua A",
    number: "10",
    neighborhood: "Centro",
    city: "São Paulo",
    state: "SP",
    postalCode: "01001000",
    municipalityCode: "3550308",
  },
};

const recipient = {
  name: "Maria Compradora",
  taxId: "39053344705",
  street: "Rua B",
  number: "20",
  neighborhood: "Jardins",
  city: "São Paulo",
  state: "SP",
  postalCode: "01415000",
  municipalityCode: "3550308",
};

describe("buildFocusNfePayload", () => {
  it("maps hand-calculated monetary totals without inventing payment auth", () => {
    // 2× R$ 25,50 + frete R$ 10,00 − desconto R$ 5,00 = R$ 56,00
    const result = buildFocusNfePayload({
      issuer,
      recipient,
      items: [
        {
          description: "Caneca",
          quantity: 2,
          unitPriceCents: 2550,
          ncm: "69111010",
          origin: "0",
          cfop: "5102",
          csosn: "102",
          sku: "CAN-1",
        },
      ],
      financials: {
        freightCents: 1000,
        discountCents: 500,
        totalAmountCents: 5600,
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.totals).toEqual({
      itemsCents: 5100,
      freightCents: 1000,
      discountCents: 500,
      invoiceCents: 5600,
    });
    expect(result.payload.valor_total).toBe(56);
    expect(result.payload.formas_pagamento).toBeUndefined();
    expect(result.payload.cnpj_emitente).toBe("11222333000181");
    expect((result.payload.destinatario as { cpf: string }).cpf).toBe("39053344705");
  });

  it("rejects missing NCM/origin/recipient address instead of inventing", () => {
    const missingNcm = buildFocusNfePayload({
      issuer,
      recipient,
      items: [{
        description: "X",
        quantity: 1,
        unitPriceCents: 100,
        ncm: "",
        origin: "0",
        cfop: "5102",
        csosn: "102",
      }],
      financials: { freightCents: 0, discountCents: 0, totalAmountCents: 100 },
    });
    expect(missingNcm.ok).toBe(false);
    if (missingNcm.ok) return;
    expect(missingNcm.code).toBe("NCM_OBRIGATORIO");

    const missingAddress = buildFocusNfePayload({
      issuer,
      recipient: { ...recipient, street: "" },
      items: [{
        description: "X",
        quantity: 1,
        unitPriceCents: 100,
        ncm: "69111010",
        origin: "0",
        cfop: "5102",
        csosn: "102",
      }],
      financials: { freightCents: 0, discountCents: 0, totalAmountCents: 100 },
    });
    expect(missingAddress.ok).toBe(false);
    if (missingAddress.ok) return;
    expect(missingAddress.code).toBe("DESTINATARIO_ENDERECO");

    const badIbge = buildFocusNfePayload({
      issuer,
      recipient: { ...recipient, municipalityCode: "35503" },
      items: [{
        description: "X",
        quantity: 1,
        unitPriceCents: 100,
        ncm: "69111010",
        origin: "0",
        cfop: "5102",
        csosn: "102",
      }],
      financials: { freightCents: 0, discountCents: 0, totalAmountCents: 100 },
    });
    expect(badIbge.ok).toBe(false);
    if (badIbge.ok) return;
    expect(badIbge.code).toBe("DESTINATARIO_IBGE");
  });

  it("preserves alphanumeric access keys with letters", () => {
    const alpha = "352607ABCDE01200018155001000000123123456789A";
    expect(alpha).toHaveLength(44);
    expect(normalizeNfeAccessKey(`NFe${alpha}`)).toBe(alpha);
    expect(normalizeNfeAccessKey(alpha)).toMatch(/[A-Za-z]/);
    expect(normalizeNfeAccessKey("123")).toBeNull();
  });

  it("translates SEFAZ rejection into plain Portuguese", () => {
    expect(translateSefazMessage("Rejeicao: NCM invalido", "778")).toMatch(/NCM/i);
    expect(translateSefazMessage("Duplicidade de NF-e", "204")).toMatch(/duplicidade/i);
  });
});

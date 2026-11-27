import { normalizeCnpj, isValidCnpj } from "@/lib/cnpj";
import type { FiscalAddress } from "@/db/schema";

export type EmitItemInput = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  ncm: string;
  origin: string;
  cfop: string;
  csosn: string;
  sku?: string;
};

export type EmitRecipientInput = {
  name: string;
  taxId: string;
  email?: string;
  phone?: string;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  postalCode: string;
  municipalityCode: string;
  complement?: string;
  country?: string;
};

export type EmitIssuerInput = {
  cnpj: string;
  razaoSocial: string;
  ie: string | null;
  crt: 1 | 4;
  address: FiscalAddress;
};

export type EmitOrderFinancials = {
  /** Sum of item totals must reconcile with order totals when freight/discount applied. */
  freightCents: number;
  discountCents: number;
  totalAmountCents: number;
  /** Only include payment auth when the channel provided a real code — never invent. */
  payment?: {
    method: string;
    amountCents: number;
    authorizationCode?: string;
  };
};

export type BuildNfePayloadInput = {
  issuer: EmitIssuerInput;
  recipient: EmitRecipientInput;
  items: EmitItemInput[];
  financials: EmitOrderFinancials;
  /** Natureza da operação — short free text. */
  natureOfOperation?: string;
};

export type PayloadBuildError = {
  ok: false;
  code: string;
  message: string;
};

export type PayloadBuildSuccess = {
  ok: true;
  payload: Record<string, unknown>;
  /** Hand-verified totals in cents for fixtures/tests. */
  totals: {
    itemsCents: number;
    freightCents: number;
    discountCents: number;
    invoiceCents: number;
  };
};

function centsToReais(cents: number): string {
  return (cents / 100).toFixed(2);
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function classifyTaxId(raw: string): { kind: "cpf" | "cnpj"; value: string } | null {
  const trimmed = raw.trim().toUpperCase().replace(/[.\-\/\s]/g, "");
  if (trimmed.length === 11 && /^\d{11}$/.test(trimmed)) {
    return { kind: "cpf", value: trimmed };
  }
  if (trimmed.length === 14 && isValidCnpj(trimmed)) {
    return { kind: "cnpj", value: normalizeCnpj(trimmed) };
  }
  return null;
}

/**
 * Build Focus model-55 JSON from real order/profile data.
 * Never invents recipient fields, NCM/origin/CFOP/CSOSN or payment auth codes.
 */
export function buildFocusNfePayload(input: BuildNfePayloadInput): PayloadBuildSuccess | PayloadBuildError {
  if (input.items.length === 0) {
    return {
      ok: false,
      code: "ITENS_AUSENTES",
      message: "O pedido não tem itens para emitir a NF-e.",
    };
  }

  for (const [index, item] of input.items.entries()) {
    if (!/^\d{8}$/.test(item.ncm.trim())) {
      return {
        ok: false,
        code: "NCM_OBRIGATORIO",
        message: `Informe o NCM (8 dígitos) do item ${index + 1} no catálogo antes de emitir.`,
      };
    }
    if (!/^\d$/.test(item.origin.trim())) {
      return {
        ok: false,
        code: "ORIGEM_OBRIGATORIA",
        message: `Informe a origem (0–8) do item ${index + 1} no catálogo antes de emitir.`,
      };
    }
    if (!/^\d{4}$/.test(item.cfop.trim())) {
      return {
        ok: false,
        code: "CFOP_OBRIGATORIO",
        message: "Informe um CFOP válido na configuração fiscal.",
      };
    }
    if (!/^\d{3}$/.test(item.csosn.trim())) {
      return {
        ok: false,
        code: "CSOSN_OBRIGATORIO",
        message: "Informe um CSOSN válido na configuração fiscal.",
      };
    }
    if (item.quantity <= 0 || item.unitPriceCents < 0) {
      return {
        ok: false,
        code: "ITEM_INVALIDO",
        message: `Quantidade ou preço inválido no item ${index + 1}.`,
      };
    }
  }

  const tax = classifyTaxId(input.recipient.taxId);
  if (!tax) {
    return {
      ok: false,
      code: "DESTINATARIO_DOC_INVALIDO",
      message: "O destinatário precisa de CPF ou CNPJ válido informado pelo canal. Não inventamos documento.",
    };
  }
  if (!input.recipient.name?.trim()) {
    return {
      ok: false,
      code: "DESTINATARIO_NOME",
      message: "O destinatário precisa de nome informado pelo canal.",
    };
  }
  for (const field of [
    "street",
    "number",
    "neighborhood",
    "city",
    "state",
    "postalCode",
    "municipalityCode",
  ] as const) {
    if (!input.recipient[field]?.trim()) {
      return {
        ok: false,
        code: "DESTINATARIO_ENDERECO",
        message:
          "O destinatário precisa de endereço completo (logradouro, número, bairro, cidade, UF, CEP e código IBGE). Não inventamos esses dados.",
      };
    }
  }
  if (!/^\d{7}$/.test(input.recipient.municipalityCode.trim())) {
    return {
      ok: false,
      code: "DESTINATARIO_IBGE",
      message:
        "O código IBGE do município do destinatário precisa ter 7 dígitos. Não inventamos esse dado.",
    };
  }

  const issuerCnpj = normalizeCnpj(input.issuer.cnpj);
  if (!isValidCnpj(issuerCnpj)) {
    return {
      ok: false,
      code: "EMITENTE_CNPJ",
      message: "O CNPJ do emitente na configuração fiscal é inválido.",
    };
  }

  const itemsCents = input.items.reduce(
    (sum, item) => sum + item.unitPriceCents * item.quantity,
    0,
  );
  const freightCents = Math.max(0, input.financials.freightCents);
  const discountCents = Math.max(0, input.financials.discountCents);
  const invoiceCents = itemsCents + freightCents - discountCents;
  if (invoiceCents < 0) {
    return {
      ok: false,
      code: "TOTAL_INVALIDO",
      message: "O total da nota ficou negativo após frete e desconto.",
    };
  }

  // Soft check: warn via error when order total diverges beyond 1 cent rounding.
  if (Math.abs(invoiceCents - input.financials.totalAmountCents) > 1) {
    return {
      ok: false,
      code: "TOTAL_DIVERGENTE",
      message:
        `O total calculado dos itens (R$ ${centsToReais(invoiceCents)}) não confere com o total do pedido (R$ ${centsToReais(input.financials.totalAmountCents)}).`,
    };
  }

  const destinatario: Record<string, unknown> = {
    nome: input.recipient.name.trim(),
    email: input.recipient.email?.trim() || undefined,
    telefone: input.recipient.phone ? onlyDigits(input.recipient.phone) : undefined,
    logradouro: input.recipient.street.trim(),
    numero: input.recipient.number.trim(),
    bairro: input.recipient.neighborhood.trim(),
    municipio: input.recipient.city.trim(),
    uf: input.recipient.state.trim().toUpperCase(),
    cep: onlyDigits(input.recipient.postalCode),
    codigo_municipio: input.recipient.municipalityCode.trim(),
    pais: input.recipient.country?.trim() || "Brasil",
  };
  if (input.recipient.complement?.trim()) {
    destinatario.complemento = input.recipient.complement.trim();
  }
  if (tax.kind === "cpf") destinatario.cpf = tax.value;
  else destinatario.cnpj = tax.value;

  const items = input.items.map((item, index) => ({
    numero_item: index + 1,
    codigo_produto: item.sku?.trim() || `ITEM${index + 1}`,
    descricao: item.description.trim(),
    codigo_ncm: item.ncm.trim(),
    cfop: item.cfop.trim(),
    unidade_comercial: "UN",
    quantidade_comercial: item.quantity,
    valor_unitario_comercial: Number(centsToReais(item.unitPriceCents)),
    valor_bruto: Number(centsToReais(item.unitPriceCents * item.quantity)),
    unidade_tributavel: "UN",
    quantidade_tributavel: item.quantity,
    valor_unitario_tributavel: Number(centsToReais(item.unitPriceCents)),
    icms_origem: Number(item.origin.trim()),
    icms_situacao_tributaria: item.csosn.trim(),
    // PIS/COFINS Simples/MEI: typically out of contribution (CSOSN path).
    pis_situacao_tributaria: "07",
    cofins_situacao_tributaria: "07",
  }));

  const payload: Record<string, unknown> = {
    natureza_operacao: input.natureOfOperation?.trim() || "Venda de mercadoria",
    data_emissao: new Date().toISOString(),
    tipo_documento: 1,
    finalidade_emissao: 1,
    local_destino: 1,
    consumidor_final: tax.kind === "cpf" ? 1 : 0,
    presenca_comprador: 2,
    cnpj_emitente: issuerCnpj,
    // CRT 4 = MEI, CRT 1 = Simples Nacional (NT 2024.001).
    modalidade_frete: freightCents > 0 ? 0 : 9,
    valor_frete: freightCents > 0 ? Number(centsToReais(freightCents)) : undefined,
    valor_desconto: discountCents > 0 ? Number(centsToReais(discountCents)) : undefined,
    valor_produtos: Number(centsToReais(itemsCents)),
    valor_total: Number(centsToReais(invoiceCents)),
    items,
    destinatario,
  };

  if (input.financials.payment) {
    const forma: Record<string, unknown> = {
      forma_pagamento: input.financials.payment.method,
      valor_pagamento: Number(centsToReais(input.financials.payment.amountCents)),
    };
    if (input.financials.payment.authorizationCode?.trim()) {
      forma.numero_autorizacao = input.financials.payment.authorizationCode.trim();
    }
    payload.formas_pagamento = [forma];
  }

  // Remove undefined keys for a clean Focus body.
  const clean = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;

  return {
    ok: true,
    payload: clean,
    totals: {
      itemsCents,
      freightCents,
      discountCents,
      invoiceCents,
    },
  };
}

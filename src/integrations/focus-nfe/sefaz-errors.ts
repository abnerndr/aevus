/**
 * Translate common SEFAZ / Focus rejection messages into plain Portuguese.
 * Unknown codes fall back to the provider message (trimmed), never invents legal advice.
 */

const KNOWN: Array<{ match: RegExp; message: string }> = [
  {
    match: /duplicidade|204/i,
    message: "A SEFAZ informou duplicidade desta nota. Confira se ela já foi autorizada antes de emitir de novo.",
  },
  {
    match: /destinat[aá]rio|dest\.|CPF|CNPJ.*inv[aá]lid/i,
    message: "A SEFAZ rejeitou os dados do destinatário. Confira CPF/CNPJ e endereço do pedido.",
  },
  {
    match: /NCM/i,
    message: "A SEFAZ rejeitou o NCM de um item. Ajuste o NCM no produto e tente novamente.",
  },
  {
    match: /CFOP/i,
    message: "A SEFAZ rejeitou o CFOP informado. Confira o CFOP padrão na configuração fiscal.",
  },
  {
    match: /CSOSN|CST/i,
    message: "A SEFAZ rejeitou a situação tributária (CSOSN). Confira o valor com seu contador.",
  },
  {
    match: /certificado|A1|PKCS/i,
    message: "A Focus/SEFAZ rejeitou o certificado digital. Renove o A1 em Configurações fiscais.",
  },
  {
    match: /timeout|tempor|indispon|503|502/i,
    message: "O serviço fiscal está temporariamente indisponível. Tente novamente em alguns minutos.",
  },
  {
    match: /autorizad/i,
    message: "A nota já está autorizada na SEFAZ.",
  },
  {
    match: /cancelad/i,
    message: "A nota já foi cancelada.",
  },
  {
    match: /prazo.*cancel|fora.*prazo|prazo.*exced/i,
    message: "O prazo para cancelamento desta nota expirou segundo a resposta da SEFAZ.",
  },
];

export function translateSefazMessage(
  raw: string | null | undefined,
  code?: string | null,
): string {
  const text = [code, raw].filter(Boolean).join(" — ").trim();
  if (!text) return "A SEFAZ rejeitou a nota sem detalhar o motivo.";
  for (const entry of KNOWN) {
    if (entry.match.test(text)) return entry.message;
  }
  if (text.length > 280) return `${text.slice(0, 277)}…`;
  return text;
}

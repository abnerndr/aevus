import { apiError } from "@/lib/api-response";

export function duplicateFeeRuleResponse() {
  return apiError(
    { code: "REGRA_DE_TAXA_DUPLICADA", message: "Já existe uma regra sua para este canal, tipo de anúncio e categoria." },
    { status: 409 },
  );
}

export function feeRuleNotFoundResponse() {
  return apiError(
    { code: "REGRA_DE_TAXA_NAO_ENCONTRADA", message: "A regra de taxa solicitada não foi encontrada." },
    { status: 404 },
  );
}

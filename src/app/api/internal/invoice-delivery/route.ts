import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { authorizationMatchesSecret } from "@/lib/secure-compare";
import { processDueInvoiceDeliveries } from "@/services/invoices";

/**
 * Tick endpoint for the DB-backed invoice delivery worker.
 * Authenticate with Authorization: Bearer ${INVOICE_DELIVERY_WORKER_SECRET}.
 */
export async function POST(request: NextRequest) {
  const secret = (process.env.INVOICE_DELIVERY_WORKER_SECRET ?? "").trim();
  if (!secret) {
    return apiError(
      {
        code: "WORKER_NAO_CONFIGURADO",
        message: "Defina INVOICE_DELIVERY_WORKER_SECRET para o worker de envio de NF-e.",
      },
      { status: 503 },
    );
  }

  const auth = request.headers.get("authorization");
  if (!authorizationMatchesSecret(auth, secret)) {
    return apiError(
      { code: "NAO_AUTORIZADO", message: "Segredo do worker inválido." },
      { status: 401 },
    );
  }

  const results = await processDueInvoiceDeliveries();
  return apiSuccess({ processed: results.length, results });
}

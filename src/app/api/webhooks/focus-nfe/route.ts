import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { applyFocusWebhook } from "@/services/invoices";

export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return apiError(
      { code: "PAYLOAD_INVALIDO", message: "Corpo do webhook Focus inválido." },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const ref =
    (typeof record.ref === "string" && record.ref)
    || (typeof record.referencia === "string" && record.referencia)
    || null;

  if (!ref) {
    return apiError(
      { code: "REF_AUSENTE", message: "Webhook Focus sem referência (ref)." },
      { status: 400 },
    );
  }

  const result = await applyFocusWebhook({
    ref,
    body: record,
    authorizationHeader: request.headers.get("authorization"),
  });

  if (!result.ok) {
    return apiError(
      { code: result.code, message: result.message },
      { status: result.status },
    );
  }

  return apiSuccess({ received: true });
}

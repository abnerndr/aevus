import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { processMercadoLivreNotification } from "@/integrations/mercadolivre/webhook";

/**
 * Mercado Livre notifications endpoint.
 * Challenge/validation: ML may GET the URL; respond 200.
 * POST body is a trigger only — never trust amounts/status from the payload alone.
 */
export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: "PAYLOAD_INVALIDO", message: "JSON inválido." } },
      { status: 400 },
    );
  }

  const notification = body && typeof body === "object"
    ? (body as Record<string, unknown>)
    : {};

  const result = await processMercadoLivreNotification(notification);

  if (!result.ok) {
    // Failures must not look like successful imports.
    return NextResponse.json(
      { success: false, error: { code: result.code, message: result.message } },
      { status: result.httpStatus },
    );
  }

  return NextResponse.json({
    success: true,
    data: {
      ignored: result.ignored ?? false,
      orderId: result.orderId,
      created: result.created,
    },
  });
}

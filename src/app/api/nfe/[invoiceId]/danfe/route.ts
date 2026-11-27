import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { apiError } from "@/lib/api-response";
import { withSession } from "@/lib/auth/route";
import { downloadInvoiceFile } from "@/services/invoices";

type Params = { params: Promise<{ invoiceId: string }> };

export function GET(request: NextRequest, { params }: Params) {
  return withSession(request, async (user) => {
    const { invoiceId } = await params;
    const result = await downloadInvoiceFile({
      ownerId: user.id,
      invoiceId,
      kind: "danfe",
    });
    if (!result.ok) {
      return apiError(
        { code: result.code, message: result.message },
        { status: result.status },
      );
    }
    return new NextResponse(new Uint8Array(result.bytes), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  });
}

import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { productListQuerySchema, productPersistSchema } from "@/schemas/products";
import { createProduct, listProducts } from "@/services/products";

function duplicateSkuResponse() {
  return apiError(
    { code: "SKU_DUPLICADO", message: "Já existe um produto com este SKU." },
    { status: 409 },
  );
}

export function GET(request: NextRequest) {
  return withSession(request, async (user, sessionId) => {
    const query = productListQuerySchema.safeParse({
      q: request.nextUrl.searchParams.get("q") ?? undefined,
      stock: request.nextUrl.searchParams.get("stock") ?? undefined,
    });
    if (!query.success) return invalidPayloadResponse();

    return apiSuccess(await listProducts(user.id, query.data), {
      headers: { [sessionIdentityHeader]: sessionId },
    });
  });
}

export function POST(request: NextRequest) {
  return withSession(request, async (user) => {
    const input = await parseJsonBody(request, productPersistSchema);
    if (!input.success) return invalidPayloadResponse();

    const product = await createProduct(user.id, input.data);
    return product ? apiSuccess(product, { status: 201 }) : duplicateSkuResponse();
  }, { requireSessionIdentity: true });
}

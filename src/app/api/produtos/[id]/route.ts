import type { NextRequest } from "next/server";

import { apiError, apiSuccess } from "@/lib/api-response";
import { invalidPayloadResponse, parseJsonBody, withSession } from "@/lib/auth/route";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { productIdSchema, productPersistSchema } from "@/schemas/products";
import { deleteProduct, getProduct, updateProduct } from "@/services/products";

type ProductRouteContext = { params: Promise<{ id: string }> };

function productNotFoundResponse() {
  return apiError(
    { code: "PRODUTO_NAO_ENCONTRADO", message: "Produto não encontrado." },
    { status: 404 },
  );
}

function duplicateSkuResponse() {
  return apiError(
    { code: "SKU_DUPLICADO", message: "Já existe um produto com este SKU." },
    { status: 409 },
  );
}

export function GET(request: NextRequest, { params }: ProductRouteContext) {
  return withSession(request, async (user, sessionId) => {
    const id = productIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const product = await getProduct(user.id, id.data);
    return product
      ? apiSuccess(product, { headers: { [sessionIdentityHeader]: sessionId } })
      : productNotFoundResponse();
  });
}

export function PUT(request: NextRequest, { params }: ProductRouteContext) {
  return withSession(request, async (user) => {
    const id = productIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const input = await parseJsonBody(request, productPersistSchema);
    if (!input.success) return invalidPayloadResponse();

    const result = await updateProduct(user.id, id.data, input.data);
    if (result.status === "not_found") return productNotFoundResponse();
    if (result.status === "conflict") return duplicateSkuResponse();
    return apiSuccess(result.product);
  }, { requireSessionIdentity: true });
}

export function DELETE(request: NextRequest, { params }: ProductRouteContext) {
  return withSession(request, async (user) => {
    const id = productIdSchema.safeParse((await params).id);
    if (!id.success) return invalidPayloadResponse();

    const result = await deleteProduct(user.id, id.data);
    if (result.status === "not_found") return productNotFoundResponse();
    if (result.status === "historical_reference") {
      return apiError(
        {
          code: "PRODUTO_COM_HISTORICO",
          message: "Este produto está vinculado a pedidos históricos e não pode ser excluído.",
        },
        { status: 409 },
      );
    }
    return apiSuccess({ id: result.id });
  }, { requireSessionIdentity: true });
}

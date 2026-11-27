import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeading } from "@/components/panel/page-heading";
import { ProductForm } from "@/components/products/product-form";
import { requirePanelSession } from "@/lib/auth/session";
import { productIdSchema } from "@/schemas/products";
import { getProduct, listConnectedStores } from "@/services/products";

export const metadata: Metadata = { title: "Editar produto" };

type EditProductPageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditarProdutoPage({ params }: EditProductPageProps) {
  const { id: sessionId, user } = await requirePanelSession();
  const id = productIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const [product, stores] = await Promise.all([
    getProduct(user.id, id.data),
    listConnectedStores(user.id),
  ]);
  if (!product) notFound();

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title="Editar produto"
        description={`Atualize ${product.title} e revise a margem por canal.`}
      />
      <ProductForm productId={product.id} sessionId={sessionId} stores={stores} />
    </div>
  );
}

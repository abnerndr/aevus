import type { Metadata } from "next";

import { PageHeading } from "@/components/panel/page-heading";
import { ProductList } from "@/components/products/product-list";
import { requirePanelSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Produtos" };

export default async function ProdutosPage() {
  const { id: sessionId } = await requirePanelSession();

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title="Produtos"
        description="Gerencie seu catálogo, estoque e preços por canal."
      />
      <ProductList sessionId={sessionId} />
    </div>
  );
}

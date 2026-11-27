import type { Metadata } from "next";

import { PageHeading } from "@/components/panel/page-heading";
import { ProductForm } from "@/components/products/product-form";
import { requirePanelSession } from "@/lib/auth/session";
import { listConnectedStores } from "@/services/products";

export const metadata: Metadata = { title: "Novo produto" };

export default async function NovoProdutoPage() {
  const { id: sessionId, user } = await requirePanelSession();
  const stores = await listConnectedStores(user.id);

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title="Novo produto"
        description="Cadastre o item e acompanhe a simulação de taxas em tempo real."
      />
      <ProductForm sessionId={sessionId} stores={stores} />
    </div>
  );
}

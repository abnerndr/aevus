import { Package } from "lucide-react";
import type { Metadata } from "next";

import { ModulePlaceholder } from "@/components/panel/module-placeholder";

export const metadata: Metadata = { title: "Produtos" };

export default function ProdutosPage() {
  return (
    <ModulePlaceholder
      title="Produtos"
      description="Gerencie seu catálogo e o estoque dos seus canais de venda."
      message="O cadastro de produtos e o controle de estoque ficarão disponíveis aqui."
      icon={Package}
    />
  );
}

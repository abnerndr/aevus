import { ShoppingBag } from "lucide-react";
import type { Metadata } from "next";

import { ModulePlaceholder } from "@/components/panel/module-placeholder";

export const metadata: Metadata = { title: "Pedidos" };

export default function PedidosPage() {
  return (
    <ModulePlaceholder
      title="Pedidos"
      description="Acompanhe as vendas dos seus canais em uma única área."
      message="Os pedidos recebidos pelos seus canais de venda aparecerão aqui."
      icon={ShoppingBag}
    />
  );
}

import type { Metadata } from "next";

import { OrdersPanel } from "@/components/orders/orders-panel";
import { PageHeading } from "@/components/panel/page-heading";
import { requirePanelSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Pedidos" };

export default async function PedidosPage() {
  const { id: sessionId } = await requirePanelSession();

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title="Pedidos"
        description="Acompanhe vendas dos três canais, confirme a baixa de estoque e veja o lucro real quando taxa e custo forem conhecidos."
      />
      <OrdersPanel sessionId={sessionId} />
    </div>
  );
}

import { Plug } from "lucide-react";
import type { Metadata } from "next";

import { ModulePlaceholder } from "@/components/panel/module-placeholder";

export const metadata: Metadata = { title: "Integrações" };

export default function IntegracoesPage() {
  return (
    <ModulePlaceholder
      title="Integrações"
      description="Reúna suas lojas e marketplaces no painel de vendas."
      message="As conexões com seus canais de venda ficarão disponíveis aqui."
      icon={Plug}
    />
  );
}

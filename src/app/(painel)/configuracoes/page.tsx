import { Settings } from "lucide-react";
import type { Metadata } from "next";

import { ModulePlaceholder } from "@/components/panel/module-placeholder";

export const metadata: Metadata = { title: "Configurações" };

export default function ConfiguracoesPage() {
  return (
    <ModulePlaceholder
      title="Configurações"
      description="Gerencie os dados e as preferências da sua operação."
      message="Os ajustes da conta e da empresa ficarão disponíveis aqui."
      icon={Settings}
    />
  );
}

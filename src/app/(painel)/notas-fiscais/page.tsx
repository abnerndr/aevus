import { FileText } from "lucide-react";
import type { Metadata } from "next";

import { ModulePlaceholder } from "@/components/panel/module-placeholder";

export const metadata: Metadata = { title: "Notas Fiscais" };

export default function NotasFiscaisPage() {
  return (
    <ModulePlaceholder
      title="Notas Fiscais"
      description="Acompanhe os documentos fiscais das suas vendas."
      message="A emissão e a consulta de notas fiscais ficarão disponíveis aqui."
      icon={FileText}
    />
  );
}

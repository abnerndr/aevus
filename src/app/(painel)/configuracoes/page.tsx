
import type { Metadata } from "next";

import { GeneralPreferences } from "@/components/panel/general-preferences";
import { PageHeading } from "@/components/panel/page-heading";
import { requirePanelUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Configurações" };

export default async function ConfiguracoesPage() {
  await requirePanelUser();

  return (
    <div className="space-y-8">
      <PageHeading
        title="Configurações"
        description="Gerencie as preferências usadas na sua operação."
      />
      <GeneralPreferences />
    </div>
  );
}

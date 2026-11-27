import type { Metadata } from "next";

import { FiscalProfileForm } from "@/components/panel/fiscal-profile-form";
import { GeneralPreferences } from "@/components/panel/general-preferences";
import { PageHeading } from "@/components/panel/page-heading";
import { FeeRulesEditor } from "@/components/products/fee-rules-editor";
import { requirePanelSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Configurações" };

export default async function ConfiguracoesPage() {
  const { id: sessionId } = await requirePanelSession();

  return (
    <div className="space-y-8">
      <PageHeading
        title="Configurações"
        description="Gerencie as preferências usadas na sua operação."
      />
      <GeneralPreferences sessionId={sessionId} />
      <FiscalProfileForm sessionId={sessionId} />
      <FeeRulesEditor sessionId={sessionId} />
    </div>
  );
}

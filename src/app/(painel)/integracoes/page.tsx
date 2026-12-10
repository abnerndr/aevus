import type { Metadata } from "next";

import { IntegrationsPanel } from "@/components/integrations/integrations-panel";
import { PageHeading } from "@/components/panel/page-heading";
import { requirePanelSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Integrações" };

export default async function IntegracoesPage() {
  const { id: sessionId } = await requirePanelSession();

  return (
    <div className="space-y-8">
      <PageHeading
        title="Integrações"
        description="Bem-vindo: vincule suas lojas dentro da plataforma. OAuth do aplicativo é do Aevus; tokens de cada loja ficam criptografados na sua conta."
      />
      <IntegrationsPanel sessionId={sessionId} />
    </div>
  );
}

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
        title="Minhas Lojas"
        description="Conecte Mercado Livre, Shopee e TikTok Shop, teste a autorização e acompanhe os guias de cada canal."
      />
      <IntegrationsPanel sessionId={sessionId} />
    </div>
  );
}

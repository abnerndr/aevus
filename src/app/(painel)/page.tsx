import { ArrowRight, FileText, Package, ShoppingBag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { DashboardSummaryPanel } from "@/components/dashboard/dashboard-summary";
import { PageHeading } from "@/components/panel/page-heading";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requirePanelSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dashboard" };

const shortcuts = [
  {
    href: "/produtos",
    title: "Produtos",
    description: "Catálogo e estoque",
    icon: Package,
  },
  {
    href: "/pedidos",
    title: "Pedidos",
    description: "Acompanhamento de vendas",
    icon: ShoppingBag,
  },
  {
    href: "/notas-fiscais",
    title: "Notas Fiscais",
    description: "Documentos de venda",
    icon: FileText,
  },
];

export default async function DashboardPage() {
  const { id: sessionId } = await requirePanelSession();

  return (
    <div className="space-y-8">
      <PageHeading
        title="Dashboard"
        description="Acompanhe faturamento, taxas, lucro estimado, NF-e pendentes e estoque baixo."
      />
      <DashboardSummaryPanel sessionId={sessionId} />
      <section className="relative isolate overflow-hidden rounded-2xl bg-[#163b32] px-6 py-8 text-white sm:px-9 sm:py-10">
        <div aria-hidden="true" className="dashboard-pattern absolute inset-y-0 right-0 -z-10 w-2/3" />
        <div className="max-w-lg">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Conecte seus canais de venda
          </h2>
          <p className="mt-2 max-w-sm text-sm leading-6 text-emerald-50/85 sm:text-base">
            A área de integrações reunirá as conexões com suas lojas e marketplaces.
          </p>
          <Button asChild className="mt-6" variant="secondary">
            <Link href="/integracoes">
              Ver integrações <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
      <section aria-labelledby="acesso-rapido">
        <h2 id="acesso-rapido" className="mb-3.5 text-lg font-semibold tracking-tight">
          Acesso rápido
        </h2>
        <div className="grid gap-3 min-[600px]:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map(({ href, title, description, icon: Icon }) => (
            <Card key={href} className="gap-0 p-0 transition-colors hover:bg-muted/50">
              <Link
                className="flex h-full items-center gap-3 rounded-xl p-4 outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring"
                href={href}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <Icon aria-hidden="true" className="size-4.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-xs leading-5 text-muted-foreground">{description}</span>
                </span>
                <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}


import type { ReactNode } from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { Brand } from "@/components/brand";
import {
  MobileNavigation,
  PanelBreadcrumb,
  PanelNavigation,
} from "@/components/panel/panel-navigation";
import { requirePanelSession } from "@/lib/auth/session";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const { id: sessionId, user } = await requirePanelSession();
  const isAdmin = user.role === "admin";

  return (
    <div className="min-h-screen md:grid md:grid-cols-[14.5rem_minmax(0,1fr)]">
      <a
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:ring-2 focus:ring-ring"
        href="#conteudo-principal"
      >
        Ir para o conteúdo
      </a>
      <aside className="sticky top-0 hidden h-screen flex-col gap-9 border-r bg-sidebar px-4 py-6 md:flex">
        <div className="px-2">
          <Brand />
        </div>
        <PanelNavigation isAdmin={isAdmin} />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b bg-sidebar px-5 sm:px-7 lg:px-10">
          <div className="md:hidden">
            <Brand />
          </div>
          <PanelBreadcrumb isAdmin={isAdmin} />
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden max-w-48 truncate text-sm text-muted-foreground md:block">{user.name}</span>
            <LogoutButton sessionId={sessionId} />
            <MobileNavigation isAdmin={isAdmin} />
          </div>
        </header>
        <main
          id="conteudo-principal"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl scroll-mt-20 px-5 py-8 sm:px-7 md:py-10 lg:px-10"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

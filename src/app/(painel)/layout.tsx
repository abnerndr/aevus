import { Layers3 } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import {
  MobileNavigation,
  PanelBreadcrumb,
  PanelNavigation,
} from "@/components/panel/panel-navigation";

function Brand() {
  return (
    <Link
      className="inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      href="/"
    >
      <span className="grid size-9 place-items-center rounded-[10px] bg-primary text-primary-foreground">
        <Layers3 aria-hidden="true" className="size-[19px]" />
      </span>
      <span className="text-[21px] font-bold tracking-tight">Aevus</span>
    </Link>
  );
}

export default function PanelLayout({ children }: { children: ReactNode }) {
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
        <PanelNavigation />
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b bg-sidebar px-5 sm:px-7 lg:px-10">
          <div className="md:hidden">
            <Brand />
          </div>
          <PanelBreadcrumb />
          <MobileNavigation />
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

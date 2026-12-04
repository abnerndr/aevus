"use client";

import {
  ChevronRight,
  FileText,
  LayoutDashboard,
  Menu,
  Package,
  Plug,
  Settings,
  ShoppingBag,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const panelLinks = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/produtos", label: "Produtos", icon: Package },
  { href: "/pedidos", label: "Pedidos", icon: ShoppingBag },
  { href: "/notas-fiscais", label: "Notas Fiscais", icon: FileText },
  { href: "/integracoes", label: "Integrações", icon: Plug },
  { href: "/configuracoes", label: "Configurações", icon: Settings },
];

const adminLink = { href: "/usuarios", label: "Usuários", icon: Users };

function linksFor(isAdmin: boolean) {
  return isAdmin ? [...panelLinks, adminLink] : panelLinks;
}

export function PanelNavigation({
  insideDialog = false,
  isAdmin = false,
}: {
  insideDialog?: boolean;
  isAdmin?: boolean;
}) {
  const segment = useSelectedLayoutSegment();
  const activeHref = segment ? `/${segment}` : "/";

  return (
    <nav aria-label="Navegação principal">
      <ul className="space-y-1">
        {linksFor(isAdmin).map(({ href, label, icon: Icon }) => {
          const isActive = href === activeHref;
          const link = (
            <Link
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                isActive
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
              href={href}
            >
              <Icon aria-hidden="true" className="size-[18px] shrink-0" />
              {label}
            </Link>
          );

          return (
            <li key={href}>
              {insideDialog ? <DialogClose asChild>{link}</DialogClose> : link}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PanelBreadcrumb({ isAdmin = false }: { isAdmin?: boolean }) {
  const segment = useSelectedLayoutSegment();
  const currentPage = linksFor(isAdmin).find(({ href }) => href === `/${segment ?? ""}`);

  return (
    <div className="hidden items-center gap-2 text-sm text-muted-foreground md:flex">
      <span>Painel de vendas</span>
      {currentPage && (
        <>
          <ChevronRight aria-hidden="true" className="size-3.5" />
          <span className="font-medium text-foreground">{currentPage.label}</span>
        </>
      )}
    </div>
  );
}

export function MobileNavigation({ isAdmin = false }: { isAdmin?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button aria-label="Abrir navegação" className="size-10 md:hidden" size="icon" variant="outline">
          <Menu aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Menu do painel</DialogTitle>
          <DialogDescription className="sr-only">
            Escolha a seção do painel de vendas que deseja abrir.
          </DialogDescription>
        </DialogHeader>
        <PanelNavigation insideDialog isAdmin={isAdmin} />
        <DialogClose asChild>
          <Button variant="outline">Fechar menu</Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

import type { Metadata } from "next";

import { PageHeading } from "@/components/panel/page-heading";
import { UsersPanel } from "@/components/panel/users-panel";
import { requireAdminSession } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Usuários" };

export default async function UsuariosPage() {
  const { id: sessionId } = await requireAdminSession();

  return (
    <div className="flex flex-col gap-8">
      <PageHeading
        title="Usuários"
        description="Crie contas de vendedores e outros administradores. A senha fica só com quem vai entrar."
      />
      <UsersPanel sessionId={sessionId} />
    </div>
  );
}

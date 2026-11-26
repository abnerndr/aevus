import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { Brand } from "@/components/brand";
import { getCurrentUser } from "@/lib/auth/session";

export default async function AccountLayout({ children }: { children: ReactNode }) {
  if (await getCurrentUser()) redirect("/");

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <Brand />
        </div>
        {children}
      </div>
    </main>
  );
}

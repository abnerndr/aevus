import type { Metadata } from "next";

import { AccountForm } from "@/components/auth/account-form";

export const metadata: Metadata = { title: "Criar conta" };

export default function RegisterPage() {
  return <AccountForm mode="cadastro" />;
}

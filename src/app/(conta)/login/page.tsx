import type { Metadata } from "next";

import { AccountForm } from "@/components/auth/account-form";

export const metadata: Metadata = { title: "Entrar" };

export default function LoginPage() {
  return <AccountForm mode="login" />;
}

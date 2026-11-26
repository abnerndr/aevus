"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";

export function LogoutButton() {
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await requestApi("/api/auth/logout", { method: "POST" });
      } catch (error) {
        if (!(error instanceof ApiRequestError && error.status === 401)) throw error;
      }
    },
    onSuccess: () => {
      queryClient.clear();
      window.location.replace("/login");
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  return (
    <Button
      className="h-10"
      disabled={logout.isPending}
      onClick={() => logout.mutate()}
      type="button"
      variant="ghost"
    >
      <LogOut aria-hidden="true" />
      {logout.isPending ? "Saindo…" : "Sair"}
    </Button>
  );
}

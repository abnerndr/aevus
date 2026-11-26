"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LogOut } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { withSessionMutationLock } from "@/lib/auth/session-mutation";

export function LogoutButton({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => withSessionMutationLock(async () => {
      try {
        await requestApi("/api/auth/logout", {
          method: "POST",
          headers: { [sessionIdentityHeader]: sessionId },
        });
      } catch (error) {
        if (!(error instanceof ApiRequestError && error.status === 401)) throw error;
      }
    }),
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

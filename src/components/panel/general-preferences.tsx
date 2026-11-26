"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import {
  generalPreferencesFormSchema,
  type GeneralPreferences as Preferences,
  type GeneralPreferencesFormInput,
} from "@/schemas/general-preferences";

const endpoint = "/api/configuracoes";
const percentageFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function preferencesQueryKey(sessionId: string) {
  return ["general-preferences", sessionId] as const;
}

function SessionChangedNotice({ error }: { error: ApiRequestError }) {
  return (
    <div className="space-y-3">
      <p className="text-destructive" role="alert">{error.message}</p>
      <Button onClick={() => window.location.reload()} variant="outline">Recarregar página</Button>
    </div>
  );
}

function toFormValues(preferences: Preferences): GeneralPreferencesFormInput {
  return {
    minimumMargin: percentageFormat.format(preferences.minimumMarginBps / 100),
    defaultTaxRate: percentageFormat.format(preferences.defaultTaxRateBps / 100),
  };
}

function PreferencesForm({
  preferences,
  sessionId,
}: {
  preferences: Preferences;
  sessionId: string;
}) {
  const queryClient = useQueryClient();
  const queryKey = preferencesQueryKey(sessionId);
  const form = useForm<GeneralPreferencesFormInput, unknown, Preferences>({
    resolver: zodResolver(generalPreferencesFormSchema),
    defaultValues: toFormValues(preferences),
    mode: "onChange",
  });
  const save = useMutation({
    mutationFn: (data: Preferences) =>
      requestApi<Preferences>(endpoint, {
        method: "PUT",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify(data),
      }),
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      form.reset(toFormValues(saved));
      toast.success("Preferências salvas.");
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 401) {
        queryClient.clear();
        window.location.replace("/login");
        return;
      }
      form.setError("root.server", { message: apiRequestErrorMessage(error) });
    },
  });
  const error = form.formState.errors.root?.server?.message;
  if (save.error instanceof ApiRequestError && save.error.status === 409) {
    return <SessionChangedNotice error={save.error} />;
  }

  return (
    <Form {...form}>
      <form noValidate onSubmit={form.handleSubmit((data) => save.mutate(data))}>
        <fieldset className="grid gap-5" disabled={save.isPending}>
          <FormField control={form.control} name="minimumMargin" render={({ field }) => (
            <FormItem>
              <FormLabel>Margem mínima de alerta (%)</FormLabel>
              <FormControl>
                <Input {...field} className="h-10 max-w-40" inputMode="decimal" />
              </FormControl>
              <FormDescription>
                Use este percentual como limite para alertar sobre margens baixas.
              </FormDescription>
              <FormMessage role="alert" />
            </FormItem>
          )} />
          <FormField control={form.control} name="defaultTaxRate" render={({ field }) => (
            <FormItem>
              <FormLabel>Alíquota padrão de imposto (%)</FormLabel>
              <FormControl>
                <Input {...field} className="h-10 max-w-40" inputMode="decimal" />
              </FormControl>
              <FormDescription>
                Percentual de referência para estimar impostos nos cálculos de margem.
              </FormDescription>
              <FormMessage role="alert" />
            </FormItem>
          )} />
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <Button className="h-10 justify-self-start" type="submit">
            {save.isPending ? "Salvando…" : "Salvar preferências"}
          </Button>
        </fieldset>
      </form>
    </Form>
  );
}

export function GeneralPreferences({ sessionId }: { sessionId: string }) {
  const preferences = useQuery({
    queryKey: preferencesQueryKey(sessionId),
    queryFn: ({ signal }) => requestApi<Preferences>(endpoint, {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });
  const error = preferences.error instanceof ApiRequestError ? preferences.error : null;

  return (
    <Card className="max-w-2xl [--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(6)]">
      <CardHeader>
        <h2 className="text-lg font-semibold">Preferências gerais</h2>
        <CardDescription>Informe valores de 0 a 100 com até duas casas decimais.</CardDescription>
      </CardHeader>
      <CardContent>
        {preferences.isPending ? (
          <p className="text-muted-foreground" role="status">Carregando preferências…</p>
        ) : error?.status === 409 ? (
          <SessionChangedNotice error={error} />
        ) : error?.status === 401 || !preferences.data ? (
          <div className="space-y-3">
            <p className="text-destructive" role="alert">{apiRequestErrorMessage(preferences.error)}</p>
            {error?.status === 401 ? (
              <Button asChild variant="outline"><Link href="/login">Entrar</Link></Button>
            ) : (
              <Button onClick={() => void preferences.refetch()} variant="outline">Tentar novamente</Button>
            )}
          </div>
        ) : (
          <PreferencesForm key={sessionId} preferences={preferences.data} sessionId={sessionId} />
        )}
      </CardContent>
    </Card>
  );
}

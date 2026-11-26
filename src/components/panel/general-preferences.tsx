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
import {
  generalPreferencesFormSchema,
  type GeneralPreferences as Preferences,
  type GeneralPreferencesFormInput,
} from "@/schemas/general-preferences";

const endpoint = "/api/configuracoes";
const preferencesQueryKey = ["general-preferences"] as const;
const percentageFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function toFormValues(preferences: Preferences): GeneralPreferencesFormInput {
  return {
    minimumMargin: percentageFormat.format(preferences.minimumMarginBps / 100),
    defaultTaxRate: percentageFormat.format(preferences.defaultTaxRateBps / 100),
  };
}

function PreferencesForm({ preferences }: { preferences: Preferences }) {
  const queryClient = useQueryClient();
  const form = useForm<GeneralPreferencesFormInput, unknown, Preferences>({
    resolver: zodResolver(generalPreferencesFormSchema),
    defaultValues: toFormValues(preferences),
    mode: "onChange",
  });
  const save = useMutation({
    mutationFn: (data: Preferences) =>
      requestApi<Preferences>(endpoint, { method: "PUT", body: JSON.stringify(data) }),
    onMutate: () => queryClient.cancelQueries({ queryKey: preferencesQueryKey }),
    onSuccess: (saved) => {
      queryClient.setQueryData(preferencesQueryKey, saved);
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

export function GeneralPreferences() {
  const preferences = useQuery({
    queryKey: preferencesQueryKey,
    queryFn: ({ signal }) => requestApi<Preferences>(endpoint, { signal }),
    retry: (count, error) => !(error instanceof ApiRequestError && error.status === 401) && count < 1,
  });
  const signedOut = preferences.error instanceof ApiRequestError && preferences.error.status === 401;

  return (
    <Card className="max-w-2xl [--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(6)]">
      <CardHeader>
        <h2 className="text-lg font-semibold">Preferências gerais</h2>
        <CardDescription>Informe valores de 0 a 100 com até duas casas decimais.</CardDescription>
      </CardHeader>
      <CardContent>
        {preferences.isPending ? (
          <p className="text-muted-foreground" role="status">Carregando preferências…</p>
        ) : signedOut || !preferences.data ? (
          <div className="space-y-3">
            <p className="text-destructive" role="alert">{apiRequestErrorMessage(preferences.error)}</p>
            {signedOut ? (
              <Button asChild variant="outline"><Link href="/login">Entrar</Link></Button>
            ) : (
              <Button onClick={() => void preferences.refetch()} variant="outline">Tentar novamente</Button>
            )}
          </div>
        ) : (
          <PreferencesForm preferences={preferences.data} />
        )}
      </CardContent>
    </Card>
  );
}

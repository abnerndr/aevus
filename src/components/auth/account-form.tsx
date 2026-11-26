"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { withSessionMutationLock } from "@/lib/auth/session-mutation";
import { loginSchema, registrationSchema, type LoginInput, type RegistrationInput } from "@/schemas/auth";

const loginFormSchema = loginSchema
  .extend({ name: z.string() })
  .transform(({ email, password }) => ({ email, password }));

export function AccountForm({ mode }: { mode: "login" | "cadastro" }) {
  const isRegistration = mode === "cadastro";
  const queryClient = useQueryClient();
  const form = useForm<RegistrationInput, unknown, LoginInput | RegistrationInput>({
    resolver: zodResolver(isRegistration ? registrationSchema : loginFormSchema),
    defaultValues: { name: "", email: "", password: "" },
    mode: "onChange",
  });
  const { mutateAsync, reset } = useMutation({
    mutationFn: (data: LoginInput | RegistrationInput) =>
      withSessionMutationLock(() =>
        requestApi(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(data) }),
      ),
    gcTime: 0,
  });

  const submit = form.handleSubmit(async (data) => {
    try {
      await mutateAsync(data);
      queryClient.clear();
      window.location.replace("/");
    } catch (error) {
      form.setError("root.server", { message: apiRequestErrorMessage(error) });
    } finally {
      reset();
    }
  });
  const error = form.formState.errors.root?.server?.message;
  const submitting = form.formState.isSubmitting;
  const actionLabel = isRegistration ? "Criar conta" : "Entrar";

  return (
    <Card className="py-6 [--card-spacing:--spacing(6)]">
      <CardHeader>
        <h1 className="text-2xl font-bold tracking-tight">{actionLabel}</h1>
        <CardDescription>
          {isRegistration ? "Comece a organizar suas vendas em um só lugar." : "Acesse seu painel de vendas."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form className="space-y-5" method="post" onSubmit={submit} noValidate>
            {isRegistration && (
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="name" className="h-10" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
            )}
            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem>
                <FormLabel>E-mail</FormLabel>
                <FormControl>
                  <Input {...field} autoComplete="email" className="h-10" type="email" />
                </FormControl>
                <FormMessage role="alert" />
              </FormItem>
            )} />
            <FormField control={form.control} name="password" render={({ field }) => (
              <FormItem>
                <FormLabel>Senha</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    autoComplete={isRegistration ? "new-password" : "current-password"}
                    className="h-10"
                    type="password"
                  />
                </FormControl>
                {isRegistration && <FormDescription>Use pelo menos 8 caracteres.</FormDescription>}
                <FormMessage role="alert" />
              </FormItem>
            )} />
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            <Button className="h-10 w-full" disabled={submitting} type="submit">
              {submitting ? (isRegistration ? "Criando conta…" : "Entrando…") : actionLabel}
            </Button>
          </form>
        </Form>
        <p className="mt-5 text-center text-sm text-muted-foreground">
          {isRegistration ? "Já tem uma conta? " : "Ainda não tem conta? "}
          <Link
            className="rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            href={isRegistration ? "/login" : "/cadastro"}
          >
            {isRegistration ? "Entrar" : "Criar conta"}
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}

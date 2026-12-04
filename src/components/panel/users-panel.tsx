"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import { adminCreateUserSchema, type AdminCreateUserInput, type ManagedUser } from "@/schemas/auth";

const roleLabels = {
  admin: "Administrador",
  seller: "Vendedor",
} as const;

export function UsersPanel({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ["usuarios", sessionId],
    queryFn: ({ signal }) => requestApi<ManagedUser[]>("/api/usuarios", {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
  });
  const form = useForm<AdminCreateUserInput>({
    resolver: zodResolver(adminCreateUserSchema),
    defaultValues: { name: "", email: "", password: "", role: "seller" },
  });
  const creation = useMutation({
    mutationFn: (data: AdminCreateUserInput) => requestApi<ManagedUser>("/api/usuarios", {
      method: "POST",
      body: JSON.stringify(data),
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    onSuccess: async (user) => {
      form.reset({ name: "", email: "", password: "", role: "seller" });
      await queryClient.invalidateQueries({ queryKey: ["usuarios", sessionId] });
      toast.success(`${user.name} pode entrar com o e-mail informado.`);
    },
  });

  const submit = form.handleSubmit(async (data) => {
    try {
      await creation.mutateAsync(data);
    } catch (error) {
      form.setError("root.server", { message: apiRequestErrorMessage(error) });
    }
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>Nova conta</CardTitle>
          <CardDescription>O usuário entra em /login com o e-mail e a senha definidos aqui.</CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form className="space-y-4" onSubmit={submit} noValidate>
              <FormField control={form.control} name="name" render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" className="h-10" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>E-mail</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" className="h-10" type="email" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="password" render={({ field }) => (
                <FormItem>
                  <FormLabel>Senha</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="new-password" className="h-10" type="password" />
                  </FormControl>
                  <FormDescription>Use pelo menos 8 caracteres.</FormDescription>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="role" render={({ field }) => (
                <FormItem>
                  <FormLabel>Papel</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger className="h-10 w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="seller">Vendedor</SelectItem>
                      <SelectItem value="admin">Administrador</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              {form.formState.errors.root?.server?.message && (
                <p className="text-sm text-destructive" role="alert">
                  {form.formState.errors.root.server.message}
                </p>
              )}
              <Button className="h-10" disabled={form.formState.isSubmitting} type="submit">
                {form.formState.isSubmitting ? "Salvando…" : "Adicionar usuário"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contas</CardTitle>
          <CardDescription>Quem já pode acessar o painel.</CardDescription>
        </CardHeader>
        <CardContent>
          {users.isPending && <p className="text-sm text-muted-foreground">Carregando usuários…</p>}
          {users.isError && (
            <p className="text-sm text-destructive" role="alert">
              {users.error instanceof ApiRequestError ? users.error.message : "Não foi possível carregar os usuários."}
            </p>
          )}
          {users.data && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Papel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.data.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>{roleLabels[user.role]}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

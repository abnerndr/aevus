"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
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
import {
  feeRuleFormSchema,
  type FeeRule,
  type FeeRuleFormInput,
  type FeeRuleInput,
} from "@/schemas/fee-rules";

import { bpsToPercentInput, centsToInput, channelLabels, formatCents } from "./format";
import { feeRuleQueryKeys } from "./product-query";

const endpoint = "/api/regras-de-taxas";

function emptyForm(channel: FeeRule["channel"] = "mercado_livre"): FeeRuleFormInput {
  return {
    channel,
    listingType: channel === "mercado_livre" ? "classic" : "standard",
    categoryId: "",
    commissionPercent: "12",
    fixedFee: "6,00",
    shippingEstimate: "0,00",
  };
}

function toFormValues(rule: FeeRule): FeeRuleFormInput {
  return {
    channel: rule.channel,
    listingType: rule.listingType,
    categoryId: rule.categoryId ?? "",
    commissionPercent: bpsToPercentInput(rule.commissionBps),
    fixedFee: centsToInput(rule.fixedFeeCents),
    shippingEstimate: centsToInput(rule.shippingEstimateCents),
  };
}

function FeeRuleFormDialog({
  open,
  onOpenChange,
  sessionId,
  initial,
  editingId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  initial: FeeRuleFormInput;
  editingId?: string;
}) {
  const queryClient = useQueryClient();
  const form = useForm<FeeRuleFormInput, unknown, FeeRuleInput>({
    resolver: zodResolver(feeRuleFormSchema),
    defaultValues: initial,
    mode: "onChange",
  });
  const save = useMutation({
    mutationFn: (data: FeeRuleInput) => requestApi<FeeRule>(
      editingId ? `${endpoint}/${editingId}` : endpoint,
      {
        method: editingId ? "PUT" : "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify(data),
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: feeRuleQueryKeys.all(sessionId) });
      toast.success(editingId ? "Regra atualizada." : "Regra personalizada salva.");
      onOpenChange(false);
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

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="max-w-lg sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editingId ? "Editar regra personalizada" : "Nova regra personalizada"}</DialogTitle>
          <DialogDescription>
            Exemplos globais são só leitura. Salve uma cópia personalizada para sobrescrever a herança.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form className="grid gap-4" noValidate onSubmit={form.handleSubmit((data) => save.mutate(data))}>
            <fieldset className="grid gap-4" disabled={save.isPending}>
              <FormField control={form.control} name="channel" render={({ field }) => (
                <FormItem>
                  <FormLabel>Canal</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger aria-label="Canal" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectGroup>
                        {Object.entries(channelLabels).map(([value, label]) => (
                          <SelectItem key={value} value={value}>{label}</SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="listingType" render={({ field }) => (
                <FormItem>
                  <FormLabel>Tipo de anúncio</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="classic, premium, standard…" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="categoryId" render={({ field }) => (
                <FormItem>
                  <FormLabel>Categoria (opcional)</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder="Deixe vazio para regra geral" />
                  </FormControl>
                  <FormDescription>Uma regra geral usa categoria vazia.</FormDescription>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <FormField control={form.control} name="commissionPercent" render={({ field }) => (
                <FormItem>
                  <FormLabel>Comissão (%)</FormLabel>
                  <FormControl>
                    <Input {...field} inputMode="decimal" />
                  </FormControl>
                  <FormMessage role="alert" />
                </FormItem>
              )} />
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField control={form.control} name="fixedFee" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Taxa fixa (R$)</FormLabel>
                    <FormControl>
                      <Input {...field} inputMode="decimal" />
                    </FormControl>
                    <FormMessage role="alert" />
                  </FormItem>
                )} />
                <FormField control={form.control} name="shippingEstimate" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Frete estimado (R$)</FormLabel>
                    <FormControl>
                      <Input {...field} inputMode="decimal" />
                    </FormControl>
                    <FormMessage role="alert" />
                  </FormItem>
                )} />
              </div>
              {form.formState.errors.root?.server?.message && (
                <p className="text-sm text-destructive" role="alert">
                  {form.formState.errors.root.server.message}
                </p>
              )}
              <Button type="submit">
                {save.isPending ? "Salvando…" : editingId ? "Salvar alterações" : "Criar regra"}
              </Button>
            </fieldset>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

export function FeeRulesEditor({
  sessionId,
  compact = false,
}: {
  sessionId: string;
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{
    open: boolean;
    initial: FeeRuleFormInput;
    editingId?: string;
  }>({ open: false, initial: emptyForm() });
  const rules = useQuery({
    queryKey: feeRuleQueryKeys.list(sessionId),
    queryFn: ({ signal }) => requestApi<FeeRule[]>(endpoint, {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });
  const deletion = useMutation({
    mutationFn: (id: string) => requestApi<{ id: string }>(`${endpoint}/${id}`, {
      method: "DELETE",
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: feeRuleQueryKeys.all(sessionId) });
      toast.success("Regra personalizada excluída.");
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 401) {
        queryClient.clear();
        window.location.replace("/login");
        return;
      }
      toast.error(apiRequestErrorMessage(error));
    },
  });

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Exemplos ilustrativos aparecem com o selo Exemplo. Regras personalizadas têm prioridade na simulação.
        </p>
        <Button
          onClick={() => setDialog({ open: true, initial: emptyForm() })}
          size="sm"
          type="button"
        >
          Nova regra
        </Button>
      </div>

      {rules.isPending ? (
        <p className="text-muted-foreground" role="status">Carregando regras…</p>
      ) : rules.isError ? (
        <div className="space-y-3">
          <p className="text-destructive" role="alert">{apiRequestErrorMessage(rules.error)}</p>
          <Button onClick={() => void rules.refetch()} variant="outline">Tentar novamente</Button>
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Canal</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Origem</TableHead>
              <TableHead>Comissão</TableHead>
              <TableHead>Taxa fixa</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rules.data.map((rule) => (
              <TableRow key={rule.id}>
                <TableCell>{channelLabels[rule.channel]}</TableCell>
                <TableCell>
                  <div className="space-y-1">
                    <div>{rule.listingType}</div>
                    <div className="text-xs text-muted-foreground">
                      {rule.categoryId ?? "Categoria geral"}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  {rule.source === "example" ? (
                    <Badge variant="outline">Exemplo</Badge>
                  ) : (
                    <Badge variant="secondary">Personalizada</Badge>
                  )}
                </TableCell>
                <TableCell>{bpsToPercentInput(rule.commissionBps)}%</TableCell>
                <TableCell>{formatCents(rule.fixedFeeCents)}</TableCell>
                <TableCell>
                  <div className="flex justify-end gap-2">
                    {rule.source === "example" ? (
                      <Button
                        onClick={() => setDialog({
                          open: true,
                          initial: toFormValues(rule),
                        })}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        Personalizar
                      </Button>
                    ) : (
                      <>
                        <Button
                          onClick={() => setDialog({
                            open: true,
                            initial: toFormValues(rule),
                            editingId: rule.id,
                          })}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Editar
                        </Button>
                        <Button
                          disabled={deletion.isPending}
                          onClick={() => deletion.mutate(rule.id)}
                          size="sm"
                          type="button"
                          variant="destructive"
                        >
                          Excluir
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <FeeRuleFormDialog
        editingId={dialog.editingId}
        initial={dialog.initial}
        key={`${dialog.editingId ?? "new"}-${dialog.open}`}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        open={dialog.open}
        sessionId={sessionId}
      />
    </div>
  );

  if (compact) return content;

  return (
    <Card className="[--card-spacing:--spacing(5)] sm:[--card-spacing:--spacing(6)]">
      <CardHeader>
        <h2 className="text-lg font-semibold">Regras de taxa por canal</h2>
        <CardDescription>
          Configure o fallback usado pelo simulador quando não houver cotação da API.
        </CardDescription>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}

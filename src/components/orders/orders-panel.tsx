"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageOpen, RefreshCw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
import { formatCents, formatOptionalCents } from "@/components/products/format";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { OrderDetail, OrderListItem } from "@/schemas/orders";

import { orderQueryKeys } from "./order-query";

const channelOptions = [
  { value: "all", label: "Todos os canais" },
  { value: "mercado_livre", label: "Mercado Livre" },
  { value: "shopee", label: "Shopee" },
  { value: "tiktok_shop", label: "TikTok Shop" },
] as const;

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

function formatWhen(value: string | null) {
  return value ? dateTime.format(new Date(value)) : "—";
}

function partyLines(party: Record<string, unknown> | null) {
  if (!party) return ["Não informado pelo canal"];
  const lines: string[] = [];
  if (typeof party.name === "string") lines.push(party.name);
  if (typeof party.taxId === "string") lines.push(`Doc.: ${party.taxId}`);
  if (typeof party.email === "string") lines.push(party.email);
  if (typeof party.phone === "string") lines.push(party.phone);
  const place = [party.city, party.state, party.postalCode]
    .filter((part): part is string => typeof part === "string" && part.length > 0)
    .join(" · ");
  if (place) lines.push(place);
  return lines.length > 0 ? lines : ["Não informado pelo canal"];
}

export function OrdersPanel({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState("all");
  const [status, setStatus] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const listKey = orderQueryKeys.list(sessionId, channel, status);
  const orders = useQuery({
    queryKey: listKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (channel !== "all") params.set("channel", channel);
      if (status !== "all") params.set("status", status);
      const query = params.toString();
      return requestApi<OrderListItem[]>(
        `/api/pedidos${query ? `?${query}` : ""}`,
        { signal, headers: { [sessionIdentityHeader]: sessionId } },
      );
    },
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });

  const detail = useQuery({
    queryKey: orderQueryKeys.detail(sessionId, selectedId ?? ""),
    enabled: Boolean(selectedId),
    queryFn: ({ signal }) => requestApi<OrderDetail>(
      `/api/pedidos/${selectedId}`,
      { signal, headers: { [sessionIdentityHeader]: sessionId } },
    ),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });

  const confirmSale = useMutation({
    mutationFn: (orderId: string) => requestApi(
      `/api/pedidos/${orderId}/confirmar-venda`,
      {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: "{}",
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      toast.success("Venda confirmada e estoque baixado.");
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

  const retrySync = useMutation({
    mutationFn: (listingId: string) => requestApi(
      "/api/pedidos/sincronizar-estoque",
      {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({ listingId }),
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      toast.success("Sincronização de estoque reenviada.");
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  const emitNfe = useMutation({
    mutationFn: (orderId: string) => requestApi(
      `/api/pedidos/${orderId}/emitir-nfe`,
      {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: "{}",
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      toast.success("Emissão de NF-e enviada à Focus.");
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  const emitNfeBatch = useMutation({
    mutationFn: (orderIds: string[]) => requestApi<{
      results: Array<{ orderId: string; ok: boolean; message?: string }>;
      failed: number;
      total: number;
    }>(
      "/api/pedidos/emitir-nfe-lote",
      {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({ orderIds }),
      },
    ),
    onSuccess: async (data) => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      if (data.failed === 0) {
        toast.success(`Lote enviado: ${data.total} pedido(s).`);
      } else if (data.failed === data.total) {
        toast.error(`Lote falhou: ${data.failed} de ${data.total} pedido(s).`);
      } else {
        toast.message(`Lote parcial: ${data.total - data.failed} ok, ${data.failed} com falha.`);
      }
      setSelectedIds([]);
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  const retryMarketplaceDelivery = useMutation({
    mutationFn: (orderId: string) => requestApi(
      `/api/pedidos/${orderId}/nfe/reenviar-marketplace`,
      {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: "{}",
      },
    ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      toast.success("Reenvio da NF-e ao marketplace solicitado.");
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  const cancelNfe = useMutation({
    mutationFn: ({ orderId, justificativa }: { orderId: string; justificativa: string }) =>
      requestApi(
        `/api/pedidos/${orderId}/nfe/cancelar`,
        {
          method: "POST",
          headers: { [sessionIdentityHeader]: sessionId },
          body: JSON.stringify({ justificativa }),
        },
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: orderQueryKeys.all(sessionId) });
      toast.success("Cancelamento da NF-e enviado à Focus.");
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  function toggleSelected(orderId: string) {
    setSelectedIds((current) => (
      current.includes(orderId)
        ? current.filter((id) => id !== orderId)
        : [...current, orderId]
    ));
  }

  const statusOptions = [
    { value: "all", label: "Todos os status" },
    ...[...new Set((orders.data ?? []).map((order) => order.status))]
      .sort()
      .map((value) => ({ value, label: value })),
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Select onValueChange={setChannel} value={channel}>
          <SelectTrigger aria-label="Filtrar por canal" className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {channelOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select onValueChange={setStatus} value={status}>
          <SelectTrigger aria-label="Filtrar por status" className="w-full sm:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {statusOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          disabled={selectedIds.length === 0 || emitNfeBatch.isPending}
          onClick={() => emitNfeBatch.mutate(selectedIds)}
        >
          Emitir NF-e em lote ({selectedIds.length})
        </Button>
      </div>

      {orders.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os pedidos</AlertTitle>
          <AlertDescription>{apiRequestErrorMessage(orders.error)}</AlertDescription>
        </Alert>
      ) : null}

      {orders.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando pedidos…</p>
      ) : null}

      {!orders.isLoading && (orders.data?.length ?? 0) === 0 ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
            <EmptyTitle>Nenhum pedido encontrado</EmptyTitle>
            <EmptyDescription>
              Importe pedidos nas integrações conectadas. Eles aparecem aqui no mesmo formato,
              com filtros por canal e status.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}

      {(orders.data?.length ?? 0) > 0 ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <span className="sr-only">Selecionar</span>
              </TableHead>
              <TableHead>Pedido</TableHead>
              <TableHead>Canal</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Data do canal</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Estoque</TableHead>
              <TableHead className="text-right">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.data?.map((order) => (
              <TableRow key={order.id}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={`Selecionar pedido ${order.externalOrderId}`}
                    checked={selectedIds.includes(order.id)}
                    onChange={() => toggleSelected(order.id)}
                  />
                </TableCell>
                <TableCell>
                  <div className="font-medium">{order.externalOrderId}</div>
                  <div className="text-xs text-muted-foreground">{order.shopName}</div>
                </TableCell>
                <TableCell>{order.channelLabel}</TableCell>
                <TableCell><Badge variant="secondary">{order.status}</Badge></TableCell>
                <TableCell>{formatWhen(order.providerCreatedAt)}</TableCell>
                <TableCell className="text-right">{formatCents(order.totalAmountCents)}</TableCell>
                <TableCell>
                  {order.stockAppliedAt
                    ? <Badge>Baixado</Badge>
                    : order.confirmable
                      ? <Badge variant="outline">Pendente</Badge>
                      : <Badge variant="secondary">Aguardando</Badge>}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedId(order.id)}
                  >
                    Detalhes
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}

      <Dialog open={Boolean(selectedId)} onOpenChange={(open) => !open && setSelectedId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Pedido {detail.data?.externalOrderId ?? "…"}
            </DialogTitle>
            <DialogDescription>
              {detail.data
                ? `${detail.data.channelLabel} · ${detail.data.shopName} · ${detail.data.status}`
                : "Carregando detalhe do pedido."}
            </DialogDescription>
          </DialogHeader>

          {detail.isError ? (
            <Alert variant="destructive">
              <AlertTitle>Falha ao abrir o pedido</AlertTitle>
              <AlertDescription>{apiRequestErrorMessage(detail.error)}</AlertDescription>
            </Alert>
          ) : null}

          {detail.data ? (
            <div className="flex flex-col gap-5 text-sm">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <h3 className="mb-1 font-medium">Comprador</h3>
                  <ul className="space-y-0.5 text-muted-foreground">
                    {partyLines(detail.data.buyer).map((line) => <li key={line}>{line}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="mb-1 font-medium">Destinatário</h3>
                  <ul className="space-y-0.5 text-muted-foreground">
                    {partyLines(detail.data.recipient).map((line) => <li key={line}>{line}</li>)}
                  </ul>
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-medium">Itens</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Qtd</TableHead>
                      <TableHead className="text-right">Preço</TableHead>
                      <TableHead className="text-right">Custo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.data.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div>{item.productTitle ?? item.title ?? item.externalItemId}</div>
                          {item.productSku ? (
                            <div className="text-xs text-muted-foreground">SKU {item.productSku}</div>
                          ) : (
                            <div className="text-xs text-amber-700 dark:text-amber-400">
                              Sem vínculo no catálogo
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">{item.quantity}</TableCell>
                        <TableCell className="text-right">{formatCents(item.unitPriceCents)}</TableCell>
                        <TableCell className="text-right">
                          {formatOptionalCents(item.unitCostCents)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <div>Total: <strong>{formatCents(detail.data.totalAmountCents)}</strong></div>
                <div>Taxa do canal: <strong>{formatOptionalCents(detail.data.marketplaceFeeCents)}</strong></div>
                <div>Desconto: <strong>{formatOptionalCents(detail.data.discountCents)}</strong></div>
                <div>Frete: <strong>{formatOptionalCents(detail.data.freightCents)}</strong></div>
                <div className="sm:col-span-2">
                  {detail.data.profit.label}:{" "}
                  <strong>
                    {detail.data.profit.kind === "known" && detail.data.profit.profitCents != null
                      ? formatCents(detail.data.profit.profitCents)
                      : "—"}
                  </strong>
                </div>
                <div>Data no canal: {formatWhen(detail.data.providerCreatedAt)}</div>
                <div>
                  Estoque:{" "}
                  {detail.data.stockAppliedAt
                    ? `baixado em ${formatWhen(detail.data.stockAppliedAt)}`
                    : "ainda não baixado"}
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-medium">NF-e</h3>
                {detail.data.invoice ? (
                  <div className="space-y-2 text-muted-foreground">
                    <div>
                      Status: <Badge>{detail.data.invoice.statusLabel}</Badge>
                    </div>
                    {detail.data.invoice.accessKey ? (
                      <div className="break-all text-xs">
                        Chave: {detail.data.invoice.accessKey}
                      </div>
                    ) : null}
                    {detail.data.invoice.errorMessage ? (
                      <Alert variant="destructive">
                        <AlertTitle>Retorno da SEFAZ</AlertTitle>
                        <AlertDescription>{detail.data.invoice.errorMessage}</AlertDescription>
                      </Alert>
                    ) : null}
                    {detail.data.invoice.deliveryStatus !== "none" ? (
                      <div>
                        Envio ao marketplace: {detail.data.invoice.deliveryStatus}
                        {detail.data.invoice.deliveryError
                          ? ` — ${detail.data.invoice.deliveryError}`
                          : ""}
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {detail.data.invoice.hasXml ? (
                        <Button asChild size="sm" variant="outline">
                          <a href={`/api/nfe/${detail.data.invoice.id}/xml`}>Baixar XML</a>
                        </Button>
                      ) : null}
                      {detail.data.invoice.hasDanfe ? (
                        <Button asChild size="sm" variant="outline">
                          <a href={`/api/nfe/${detail.data.invoice.id}/danfe`}>Baixar DANFE</a>
                        </Button>
                      ) : null}
                      {detail.data.invoice.status === "authorized"
                        && detail.data.invoice.deliveryStatus !== "delivered" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={retryMarketplaceDelivery.isPending}
                          onClick={() => retryMarketplaceDelivery.mutate(detail.data!.id)}
                        >
                          <RefreshCw data-icon="inline-start" />
                          Reenviar ao marketplace
                        </Button>
                      ) : null}
                      {detail.data.invoice.status === "authorized"
                        && detail.data.invoice.cancellationAllowed === true ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={cancelNfe.isPending}
                          onClick={() => {
                            const justificativa = window.prompt(
                              "Justificativa do cancelamento (mínimo 15 caracteres):",
                            );
                            if (!justificativa) return;
                            cancelNfe.mutate({
                              orderId: detail.data!.id,
                              justificativa,
                            });
                          }}
                        >
                          Cancelar NF-e
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="text-muted-foreground">Nenhuma NF-e emitida para este pedido.</p>
                )}
              </div>

              {detail.data.stockSyncErrors.length > 0 ? (
                <Alert>
                  <AlertTitle>Sincronização de estoque pendente</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>
                      A baixa interna já ocorreu. Atualize os outros canais com a quantidade atual
                      do produto (o canal da venda não é reenviado).
                    </p>
                    {detail.data.stockSyncErrors.map((entry) => (
                      <div key={entry.listingId} className="flex flex-wrap items-center gap-2">
                        <span>
                          {entry.channel}: {entry.error ?? entry.status}
                        </span>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={retrySync.isPending}
                          onClick={() => retrySync.mutate(entry.listingId)}
                        >
                          <RefreshCw data-icon="inline-start" />
                          Tentar de novo
                        </Button>
                      </div>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Carregando…</p>
          )}

          <DialogFooter className="flex-wrap gap-2">
            <Button variant="outline" onClick={() => setSelectedId(null)}>Fechar</Button>
            {detail.data?.confirmable ? (
              <Button
                disabled={confirmSale.isPending}
                onClick={() => detail.data && confirmSale.mutate(detail.data.id)}
              >
                Confirmar venda e baixar estoque
              </Button>
            ) : null}
            {detail.data && detail.data.invoice?.status !== "authorized" ? (
              <Button
                disabled={emitNfe.isPending}
                onClick={() => detail.data && emitNfe.mutate(detail.data.id)}
              >
                Emitir NF-e
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

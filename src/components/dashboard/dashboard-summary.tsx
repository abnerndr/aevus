"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileText, Package, Receipt, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { formatCents, formatOptionalCents } from "@/components/products/format";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { DashboardSummary } from "@/services/dashboard-aggregate";
import {
  DASHBOARD_PERIOD_DAYS,
  type DashboardPeriodDays,
} from "@/services/dashboard-period";

import { dashboardQueryKeys } from "./dashboard-query";

const periodLabels: Record<DashboardPeriodDays, string> = {
  7: "7 dias",
  30: "30 dias",
  90: "90 dias",
};

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

export function DashboardSummaryPanel({ sessionId }: { sessionId: string }) {
  const [period, setPeriod] = useState<DashboardPeriodDays>(30);

  const summary = useQuery({
    queryKey: dashboardQueryKeys.summary(sessionId, period),
    queryFn: ({ signal }) =>
      requestApi<DashboardSummary>(`/api/dashboard?period=${period}`, {
        signal,
        headers: { [sessionIdentityHeader]: sessionId },
      }),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });

  return (
    <section className="space-y-4" aria-labelledby="resumo-vendas">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="resumo-vendas" className="text-lg font-semibold tracking-tight">
            Resumo de vendas
          </h2>
          <p className="text-sm text-muted-foreground">
            Números a partir dos mesmos pedidos do painel, filtrados pela data do canal.
          </p>
        </div>
        <div role="group" aria-label="Filtrar período">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(period)}
            onValueChange={(value) => {
              if (!value) return;
              const next = Number(value) as DashboardPeriodDays;
              if ((DASHBOARD_PERIOD_DAYS as readonly number[]).includes(next)) {
                setPeriod(next);
              }
            }}
          >
            {DASHBOARD_PERIOD_DAYS.map((days) => (
              <ToggleGroupItem key={days} value={String(days)} aria-label={periodLabels[days]}>
                {periodLabels[days]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </div>

      {summary.isLoading ? <DashboardSkeleton /> : null}

      {summary.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar o resumo</AlertTitle>
          <AlertDescription>{apiRequestErrorMessage(summary.error)}</AlertDescription>
        </Alert>
      ) : null}

      {summary.data ? <DashboardCards data={summary.data} /> : null}
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      role="status"
      aria-label="Carregando resumo"
    >
      {Array.from({ length: 5 }).map((_, index) => (
        <Card key={index} className="gap-3">
          <CardHeader className="pb-0">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </CardHeader>
          <CardContent className="space-y-2">
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-3 w-40" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function DashboardCards({ data }: { data: DashboardSummary }) {
  const emptySales = data.eligibleOrderCount === 0;

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Período: {dateTime.format(new Date(data.period.start))} —{" "}
        {dateTime.format(new Date(data.period.end))} ({data.period.timezone})
      </p>

      {emptySales ? (
        <Empty className="border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Wallet aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Nenhuma venda elegível no período</EmptyTitle>
            <EmptyDescription>
              Importe pedidos nas integrações. Cancelados e não pagos ficam de fora do faturamento.
            </EmptyDescription>
          </EmptyHeader>
          <Button asChild variant="outline" size="sm">
            <Link href="/integracoes">Ir para integrações</Link>
          </Button>
        </Empty>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader className="pb-0">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Wallet className="size-4" aria-hidden="true" />
              <CardTitle>Faturamento bruto</CardTitle>
            </div>
            <CardDescription>
              {data.eligibleOrderCount} pedido{data.eligibleOrderCount === 1 ? "" : "s"} elegível
              {data.eligibleOrderCount === 1 ? "" : "eis"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold tracking-tight">
              {formatCents(data.grossRevenueCents)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Receipt className="size-4" aria-hidden="true" />
              <CardTitle>Taxas por canal</CardTitle>
            </div>
            <CardDescription>Soma das taxas conhecidas no período</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.feesByChannel.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sem taxas no período.</p>
            ) : (
              data.feesByChannel.map((row) => (
                <div key={row.channel} className="flex items-baseline justify-between gap-2 text-sm">
                  <span>{row.channelLabel}</span>
                  <span className="font-medium tabular-nums">
                    {formatOptionalCents(row.knownOrderCount > 0 ? row.feeCents : null)}
                    {row.unknownFeeOrderCount > 0 ? (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({row.unknownFeeOrderCount} sem taxa)
                      </span>
                    ) : null}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <div className="flex items-center gap-2 text-muted-foreground">
              <TrendingUp className="size-4" aria-hidden="true" />
              <CardTitle>Lucro líquido estimado</CardTitle>
            </div>
            <CardDescription>{data.estimatedProfit.label}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-2xl font-semibold tracking-tight">
              {data.estimatedProfit.profitCents == null
                ? "—"
                : formatCents(data.estimatedProfit.profitCents)}
            </p>
            {data.estimatedProfit.kind !== "known" ? (
              <Badge variant="secondary">Cobertura incompleta</Badge>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <div className="flex items-center gap-2 text-muted-foreground">
              <FileText className="size-4" aria-hidden="true" />
              <CardTitle>NF-e pendentes</CardTitle>
            </div>
            <CardDescription>
              Autorização SEFAZ ≠ entrega ao marketplace
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <span>Aguardando autorização</span>
              <span className="font-medium tabular-nums">
                {data.pendingInvoices.awaitingAuthorizationCount}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Autorizadas, envio ao canal</span>
              <span className="font-medium tabular-nums">
                {data.pendingInvoices.awaitingMarketplaceDeliveryCount}
              </span>
            </div>
            <Button asChild variant="link" className="h-auto px-0" size="sm">
              <Link href="/pedidos">Ver pedidos</Link>
            </Button>
          </CardContent>
        </Card>

        <Card className="sm:col-span-2 xl:col-span-1">
          <CardHeader className="pb-0">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Package className="size-4" aria-hidden="true" />
              <CardTitle>Estoque baixo</CardTitle>
            </div>
            <CardDescription>
              Limite: {data.lowStock.threshold} unidades ou menos
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.lowStock.products.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum alerta no momento.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {data.lowStock.products.slice(0, 5).map((product) => (
                  <li key={product.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span className="font-medium">{product.sku}</span>
                      <span className="text-muted-foreground"> · {product.title}</span>
                    </span>
                    <Badge variant={product.stock === 0 ? "destructive" : "secondary"}>
                      {product.stock}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
            {data.lowStock.products.length > 5 ? (
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <AlertTriangle className="size-3" aria-hidden="true" />
                +{data.lowStock.products.length - 5} produto(s)
              </p>
            ) : null}
            <Button asChild variant="link" className="h-auto px-0" size="sm">
              <Link href="/produtos">Ver produtos</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

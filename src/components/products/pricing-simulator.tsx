"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { FeeRule } from "@/schemas/fee-rules";
import type { MarketplaceFeeQuote } from "@/schemas/pricing";
import type { ConnectedStore } from "@/schemas/products";
import { Loader2, Store } from "lucide-react";

import {
  createPricingSimulation,
  pricingSourceLabel,
} from "./pricing-simulator-model";
import {
  bpsToPercentInput,
  channelLabels,
  formatCents,
  formatCommissionPercent,
  formatMarginBps,
  formatOptionalCents,
  listingTypeSuggestions,
} from "./format";

export type PricingSimulatorValues = {
  costPrice: string;
  salePrice: string;
  weightG: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
};

type PricingSimulatorProps = {
  stores: readonly ConnectedStore[];
  rules: readonly FeeRule[];
  values: PricingSimulatorValues;
  taxRateBps: number;
  minimumMarginBps: number;
  sessionId?: string;
  onOpenFeeRules?: () => void;
};

export function PricingSimulator({
  stores,
  rules,
  values,
  taxRateBps,
  minimumMarginBps,
  sessionId,
  onOpenFeeRules,
}: PricingSimulatorProps) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "");
  const [mode, setMode] = useState<"sale" | "margin">("sale");
  const [desiredMargin, setDesiredMargin] = useState(
    bpsToPercentInput(minimumMarginBps || 2000),
  );
  const [listingType, setListingType] = useState("classic");
  const [categoryId, setCategoryId] = useState("");
  const [logisticType, setLogisticType] = useState("");
  const [shippingMode, setShippingMode] = useState("");
  const [taxRegime, setTaxRegime] = useState<"MEI" | "SIMPLES_NACIONAL">("SIMPLES_NACIONAL");
  const [liveQuote, setLiveQuote] = useState<MarketplaceFeeQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const selectedStore = stores.find((store) => store.id === storeId) ?? stores[0];
  const suggestions = selectedStore
    ? listingTypeSuggestions[selectedStore.channel]
    : listingTypeSuggestions.mercado_livre;

  const simulation = useMemo(
    () => createPricingSimulation({
      stores,
      storeId: selectedStore?.id ?? storeId,
      rules,
      mode,
      costPrice: values.costPrice,
      salePrice: values.salePrice,
      desiredMargin,
      listingType,
      categoryId,
      logisticType,
      shippingMode,
      weightG: values.weightG,
      lengthCm: values.lengthCm,
      widthCm: values.widthCm,
      heightCm: values.heightCm,
      taxRegime,
      taxRateBps,
      minimumMarginBps,
      quote: liveQuote ?? undefined,
    }),
    [
      stores,
      selectedStore?.id,
      storeId,
      rules,
      mode,
      values,
      desiredMargin,
      listingType,
      categoryId,
      logisticType,
      shippingMode,
      taxRegime,
      taxRateBps,
      minimumMarginBps,
      liveQuote,
    ],
  );

  async function fetchLiveQuote() {
    if (!sessionId || !selectedStore || selectedStore.channel !== "mercado_livre") return;
    const sale = values.salePrice.trim().replace(",", ".");
    if (!/^\d+(?:\.\d{1,2})?$/.test(sale)) {
      toast.error("Informe um preço de venda válido antes de cotar na API.");
      return;
    }
    const [whole, decimals = ""] = sale.split(".");
    const salePriceCents = Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
    setQuoteLoading(true);
    setQuoteError(null);
    try {
      const data = await requestApi<{ quote: MarketplaceFeeQuote; source: "api" }>(
        `/api/integracoes/${selectedStore.channel}/cotacao`,
        {
          method: "POST",
          headers: { [sessionIdentityHeader]: sessionId },
          body: JSON.stringify({
            storeId: selectedStore.id,
            salePriceCents,
            context: {
              listingType,
              categoryId: categoryId.trim() || null,
              storeId: selectedStore.id,
              logisticType: logisticType.trim() || undefined,
              shippingMode: shippingMode.trim() || undefined,
            },
          }),
        },
      );
      setLiveQuote(data.quote);
      toast.success("Cotação da API do Mercado Livre aplicada.");
    } catch (error) {
      setLiveQuote(null);
      const message = apiRequestErrorMessage(error);
      setQuoteError(message);
      toast.error(message);
    } finally {
      setQuoteLoading(false);
    }
  }

  if (simulation.status === "empty_stores") {
    return (
      <Card className="h-fit">
        <CardHeader>
          <h2 className="text-lg font-semibold">Simulador de taxas</h2>
          <CardDescription>
            Conecte uma loja para simular comissão, frete e margem por canal.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Store /></EmptyMedia>
              <EmptyTitle>Nenhuma loja conectada</EmptyTitle>
              <EmptyDescription>
                As integrações de marketplace entram nas próximas etapas. Até lá,
                use exemplos e regras personalizadas nas configurações.
              </EmptyDescription>
            </EmptyHeader>
            <Button asChild variant="outline">
              <Link href="/integracoes">Ver integrações</Link>
            </Button>
          </Empty>
        </CardContent>
      </Card>
    );
  }

  const result = simulation.status === "ready" ? simulation.result : null;

  return (
    <Card className="h-fit">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">Simulador de taxas</h2>
            <CardDescription>
              Recalcula localmente enquanto você digita. Em lojas Mercado Livre conectadas,
              busque a cotação oficial da API (com fallback honesto para a regra configurada).
            </CardDescription>
          </div>
          {onOpenFeeRules && (
            <Button onClick={onOpenFeeRules} size="sm" type="button" variant="outline">
              Editar regras
            </Button>
          )}
        </div>
        <ToggleGroup
          aria-label="Modo de simulação"
          onValueChange={(value) => {
            if (value === "sale" || value === "margin") setMode(value);
          }}
          type="single"
          value={mode}
          variant="outline"
        >
          <ToggleGroupItem value="sale">Por preço de venda</ToggleGroupItem>
          <ToggleGroupItem value="margin">Por margem desejada</ToggleGroupItem>
        </ToggleGroup>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="simulator-store">Loja</Label>
            <Select
              onValueChange={(value) => {
                if (!value) return;
                setStoreId(value);
                setLiveQuote(null);
                setQuoteError(null);
                const store = stores.find((item) => item.id === value);
                if (store) {
                  const next = listingTypeSuggestions[store.channel][0];
                  setListingType(next);
                }
              }}
              value={selectedStore?.id}
            >
              <SelectTrigger aria-label="Loja conectada" className="w-full" id="simulator-store">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {stores.map((store) => (
                    <SelectItem key={store.id} value={store.id}>
                      {channelLabels[store.channel]} · {store.shopName}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {sessionId && selectedStore?.channel === "mercado_livre" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={quoteLoading}
                onClick={() => void fetchLiveQuote()}
              >
                {quoteLoading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
                Cotação API Mercado Livre
              </Button>
              {liveQuote ? <Badge variant="secondary">API ativa</Badge> : null}
              {quoteError ? (
                <p className="text-xs text-muted-foreground">
                  Fallback: regra configurada. {quoteError}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="simulator-listing">Tipo de anúncio</Label>
              <Input
                id="simulator-listing"
                list="listing-type-suggestions"
                onChange={(event) => setListingType(event.target.value)}
                value={listingType}
              />
              <datalist id="listing-type-suggestions">
                {suggestions.map((type) => (
                  <option key={type} value={type} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="simulator-category">Categoria (opcional)</Label>
              <Input
                id="simulator-category"
                onChange={(event) => setCategoryId(event.target.value)}
                placeholder="Ex.: MLB123"
                value={categoryId}
              />
            </div>
          </div>

          {mode === "margin" && (
            <div className="grid gap-2">
              <Label htmlFor="simulator-margin">Margem desejada (%)</Label>
              <Input
                id="simulator-margin"
                inputMode="decimal"
                onChange={(event) => setDesiredMargin(event.target.value)}
                value={desiredMargin}
              />
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="simulator-logistic">Logística (opcional)</Label>
              <Input
                id="simulator-logistic"
                onChange={(event) => setLogisticType(event.target.value)}
                value={logisticType}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="simulator-shipping-mode">Modo de frete (opcional)</Label>
              <Input
                id="simulator-shipping-mode"
                onChange={(event) => setShippingMode(event.target.value)}
                placeholder="Ex.: frete grátis"
                value={shippingMode}
              />
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="simulator-tax-regime">Regime fiscal da estimativa</Label>
            <Select
              onValueChange={(value) => {
                if (value === "MEI" || value === "SIMPLES_NACIONAL") setTaxRegime(value);
              }}
              value={taxRegime}
            >
              <SelectTrigger aria-label="Regime fiscal" className="w-full" id="simulator-tax-regime">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="SIMPLES_NACIONAL">Simples Nacional</SelectItem>
                  <SelectItem value="MEI">MEI</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Usa a alíquota de {bpsToPercentInput(taxRateBps)}% das preferências.
              Estimativa de precificação, não cálculo legal do DAS.
            </p>
          </div>
        </div>

        <Separator />

        {simulation.status === "incomplete" && (
          <p className="text-sm text-muted-foreground" role="status">
            Preencha custo, {mode === "sale" ? "preço de venda" : "margem desejada"},
            tipo de anúncio e peso para ver a simulação.
          </p>
        )}

        {result && !result.ok && (
          <Alert variant="destructive">
            <AlertTitle>Simulação indisponível</AlertTitle>
            <AlertDescription>{result.message}</AlertDescription>
          </Alert>
        )}

        {result?.ok && (
          <div className="space-y-3" aria-live="polite">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">{pricingSourceLabel(result.marketplaceFeeSource)}</Badge>
              <Badge variant="outline">Frete: {pricingSourceLabel(result.shippingSource)}</Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Preço de venda</dt>
                <dd className="font-medium">{formatCents(result.salePriceCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Comissão (%)</dt>
                <dd className="font-medium">{formatCommissionPercent(result.commissionBps)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Taxa fixa</dt>
                <dd className="font-medium">{formatOptionalCents(result.fixedFeeCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Taxa do canal (total)</dt>
                <dd className="font-medium">{formatCents(result.marketplaceFeeCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Frete estimado</dt>
                <dd className="font-medium">{formatCents(result.shippingEstimateCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Imposto estimado</dt>
                <dd className="font-medium">{formatCents(result.taxEstimateCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Valor líquido</dt>
                <dd className="font-medium">{formatCents(result.proceedsCents)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Lucro líquido</dt>
                <dd className="font-medium">{formatCents(result.netProfitCents)}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground">Margem</dt>
                <dd className="font-medium">{formatMarginBps(result.marginBps)}</dd>
              </div>
            </dl>
            {result.belowMinimumMargin && (
              <Alert variant="destructive">
                <AlertTitle>Margem abaixo do mínimo</AlertTitle>
                <AlertDescription>
                  Sua preferência mínima é {bpsToPercentInput(minimumMarginBps)}%.
                  Ajuste o preço ou as taxas antes de publicar.
                </AlertDescription>
              </Alert>
            )}
            <p className="text-xs text-muted-foreground">
              Cotação ao vivo dos marketplaces entra com os adapters. O simulador
              aceita `MarketplaceFeeQuote` quando houver preço e contexto idênticos.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

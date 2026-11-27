"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, RefreshCw, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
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
import type { SellerAttributeField } from "@/integrations/mercadolivre/category-attributes";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { ConnectedStore } from "@/schemas/products";

type PublishMercadoLivreProps = {
  sessionId: string;
  productId: string;
  stores: readonly ConnectedStore[];
  defaultSalePrice: string;
};

type AttributesResponse = {
  categoryId: string;
  attributes: SellerAttributeField[];
  required: SellerAttributeField[];
};

function salePriceToCents(value: string) {
  const [whole, decimals = ""] = value.replace(",", ".").split(".");
  return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
}

export function PublishMercadoLivre({
  sessionId,
  productId,
  stores,
  defaultSalePrice,
}: PublishMercadoLivreProps) {
  const mlStores = stores.filter((store) => store.channel === "mercado_livre");
  const [storeId, setStoreId] = useState(mlStores[0]?.id ?? "");
  const [listingType, setListingType] = useState("classic");
  const [categoryId, setCategoryId] = useState("");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [salePrice, setSalePrice] = useState(defaultSalePrice);
  const [warehouseStoreId, setWarehouseStoreId] = useState("");
  const [networkNodeId, setNetworkNodeId] = useState("");
  const [logisticType, setLogisticType] = useState("");
  const [externalItemId, setExternalItemId] = useState("");
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>({});

  const attributesEnabled = Boolean(storeId && categoryQuery.trim());

  const attributesQuery = useQuery({
    queryKey: ["ml-category-attributes", storeId, categoryQuery],
    enabled: attributesEnabled,
    queryFn: () =>
      requestApi<AttributesResponse>(
        `/api/integracoes/mercado_livre/atributos?storeId=${encodeURIComponent(storeId)}&categoryId=${encodeURIComponent(categoryQuery.trim())}`,
        { headers: { [sessionIdentityHeader]: sessionId } },
      ),
  });

  const requiredFields = useMemo(
    () => attributesQuery.data?.required ?? [],
    [attributesQuery.data?.required],
  );
  const optionalFields = useMemo(
    () => (attributesQuery.data?.attributes ?? []).filter((field) => !field.required),
    [attributesQuery.data?.attributes],
  );

  const missingRequiredLabels = requiredFields
    .filter((field) => !attributeValues[field.id]?.trim())
    .map((field) => field.label);

  const publish = useMutation({
    mutationFn: async () => {
      const publicationMetadata: Record<string, unknown> = {};
      if (warehouseStoreId.trim()) {
        publicationMetadata.warehouseStoreId = warehouseStoreId.trim();
      }
      if (networkNodeId.trim()) {
        publicationMetadata.networkNodeId = networkNodeId.trim();
      }
      if (logisticType.trim()) {
        publicationMetadata.logisticType = logisticType.trim();
      }

      const attributes: Record<string, string> = {};
      for (const [id, value] of Object.entries(attributeValues)) {
        if (value.trim()) attributes[id] = value.trim();
      }

      return requestApi<{
        listingId: string;
        externalItemId: string;
        syncStatus: string;
      }>(`/api/produtos/${productId}/publicar`, {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({
          storeId,
          listingType,
          categoryId: categoryId.trim() || categoryQuery.trim(),
          salePriceCents: salePriceToCents(salePrice),
          attributes: Object.keys(attributes).length > 0 ? attributes : undefined,
          publicationMetadata,
          externalItemId: externalItemId.trim() || undefined,
        }),
      });
    },
    onSuccess: (data) => {
      toast.success(
        data.syncStatus === "synced"
          ? `Anúncio ${data.externalItemId} publicado/vinculado no Mercado Livre.`
          : "Publicação registrada.",
      );
      if (data.externalItemId) setExternalItemId(data.externalItemId);
    },
    onError: (error) => {
      toast.error(apiRequestErrorMessage(error));
    },
  });

  if (mlStores.length === 0) {
    return (
      <Alert>
        <AlertTitle>Publicar no Mercado Livre</AlertTitle>
        <AlertDescription>
          Conecte uma loja Mercado Livre em Minhas Lojas para consultar categorias/atributos e
          publicar. Sem loja conectada não há consulta autenticada de atributos na API.
        </AlertDescription>
      </Alert>
    );
  }

  const activeCategory = categoryId.trim() || categoryQuery.trim();

  return (
    <Card>
      <CardHeader>
        <h2 className="text-lg font-semibold">Publicar no Mercado Livre</h2>
        <CardDescription>
          Informe a categoria MLB, carregue os atributos obrigatórios (rótulos em português da API)
          e preencha logística/depósito quando a conta usar warehouse_management.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="ml-store">Loja</Label>
          <Select value={storeId} onValueChange={setStoreId}>
            <SelectTrigger id="ml-store">
              <SelectValue placeholder="Selecione a loja" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {mlStores.map((store) => (
                  <SelectItem key={store.id} value={store.id}>
                    {store.shopName}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="ml-listing-type">Tipo de anúncio</Label>
            <Select value={listingType} onValueChange={setListingType}>
              <SelectTrigger id="ml-listing-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="classic">Clássico</SelectItem>
                  <SelectItem value="premium">Premium</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ml-category">Categoria MLB</Label>
            <Input
              id="ml-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              placeholder="Ex.: MLB1234"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!storeId || !categoryId.trim() || attributesQuery.isFetching}
            onClick={() => {
              setCategoryQuery(categoryId.trim());
              setAttributeValues({});
            }}
          >
            {attributesQuery.isFetching ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            Consultar atributos
          </Button>
          <p className="text-muted-foreground text-sm">
            A árvore completa de categorias exige credenciais da API; com a loja conectada carregamos
            os atributos obrigatórios desta categoria.
          </p>
        </div>
        {attributesQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Não foi possível carregar atributos</AlertTitle>
            <AlertDescription>{apiRequestErrorMessage(attributesQuery.error)}</AlertDescription>
          </Alert>
        ) : null}
        {requiredFields.length > 0 ? (
          <div className="grid gap-3">
            <p className="text-sm font-medium">Atributos obrigatórios</p>
            {requiredFields.map((field) => (
              <AttributeField
                key={field.id}
                field={field}
                value={attributeValues[field.id] ?? ""}
                onChange={(value) =>
                  setAttributeValues((current) => ({ ...current, [field.id]: value }))
                }
              />
            ))}
          </div>
        ) : null}
        {optionalFields.length > 0 ? (
          <div className="grid gap-3">
            <p className="text-muted-foreground text-sm font-medium">Atributos opcionais</p>
            {optionalFields.slice(0, 8).map((field) => (
              <AttributeField
                key={field.id}
                field={field}
                value={attributeValues[field.id] ?? ""}
                onChange={(value) =>
                  setAttributeValues((current) => ({ ...current, [field.id]: value }))
                }
              />
            ))}
          </div>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="ml-price">Preço de venda (R$)</Label>
            <Input
              id="ml-price"
              value={salePrice}
              onChange={(event) => setSalePrice(event.target.value)}
              inputMode="decimal"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ml-external">ID externo (vínculo)</Label>
            <Input
              id="ml-external"
              value={externalItemId}
              onChange={(event) => setExternalItemId(event.target.value)}
              placeholder="Opcional — atualiza anúncio existente"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="grid gap-2">
            <Label htmlFor="ml-logistic">Tipo de logística</Label>
            <Input
              id="ml-logistic"
              value={logisticType}
              onChange={(event) => setLogisticType(event.target.value)}
              placeholder="Ex.: fulfillment, cross_docking"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ml-warehouse">Depósito (store_id)</Label>
            <Input
              id="ml-warehouse"
              value={warehouseStoreId}
              onChange={(event) => setWarehouseStoreId(event.target.value)}
              placeholder="Obrigatório se warehouse_management"
              autoComplete="off"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ml-network-node">Nó da rede (opcional)</Label>
            <Input
              id="ml-network-node"
              value={networkNodeId}
              onChange={(event) => setNetworkNodeId(event.target.value)}
              placeholder="network_node_id"
              autoComplete="off"
            />
          </div>
        </div>
        {missingRequiredLabels.length > 0 && !externalItemId.trim() ? (
          <p className="text-muted-foreground text-sm">
            Ainda faltam: {missingRequiredLabels.join(", ")}.
          </p>
        ) : null}
        <Button
          type="button"
          disabled={
            publish.isPending
            || !storeId
            || !activeCategory
            || (!externalItemId.trim() && missingRequiredLabels.length > 0 && requiredFields.length > 0)
          }
          onClick={() => publish.mutate()}
        >
          {publish.isPending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : (
            <Upload data-icon="inline-start" />
          )}
          Publicar / vincular
        </Button>
      </CardContent>
    </Card>
  );
}

function AttributeField({
  field,
  value,
  onChange,
}: {
  field: SellerAttributeField;
  value: string;
  onChange: (value: string) => void;
}) {
  const fieldId = `ml-attr-${field.id}`;
  if (field.options.length > 0) {
    return (
      <div className="grid gap-2">
        <Label htmlFor={fieldId}>{field.label}</Label>
        <Select value={value || undefined} onValueChange={onChange}>
          <SelectTrigger id={fieldId}>
            <SelectValue placeholder={`Selecione ${field.label.toLowerCase()}`} />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {field.options.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <Label htmlFor={fieldId}>{field.label}</Label>
      <Input
        id={fieldId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
      />
    </div>
  );
}

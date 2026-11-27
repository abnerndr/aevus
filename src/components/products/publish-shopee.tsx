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
import type { SellerAttributeField } from "@/integrations/shopee/category-attributes";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { ConnectedStore } from "@/schemas/products";

type PublishShopeeProps = {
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

export function PublishShopee({
  sessionId,
  productId,
  stores,
  defaultSalePrice,
}: PublishShopeeProps) {
  const shopeeStores = stores.filter((store) => store.channel === "shopee");
  const [storeId, setStoreId] = useState(shopeeStores[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [salePrice, setSalePrice] = useState(defaultSalePrice);
  const [locationId, setLocationId] = useState("");
  const [externalItemId, setExternalItemId] = useState("");
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>({});

  const attributesEnabled = Boolean(storeId && categoryQuery.trim());

  const attributesQuery = useQuery({
    queryKey: ["shopee-category-attributes", storeId, categoryQuery],
    enabled: attributesEnabled,
    queryFn: () =>
      requestApi<AttributesResponse>(
        `/api/integracoes/shopee/atributos?storeId=${encodeURIComponent(storeId)}&categoryId=${encodeURIComponent(categoryQuery.trim())}`,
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

  const publishMutation = useMutation({
    mutationFn: async () => {
      const attributes: Record<string, unknown> = {};
      for (const [id, value] of Object.entries(attributeValues)) {
        if (!value.trim()) continue;
        attributes[id] = value.trim();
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
          listingType: "shopee",
          categoryId: categoryId.trim() || categoryQuery.trim(),
          salePriceCents: salePriceToCents(salePrice),
          attributes,
          publicationMetadata: {
            ...(locationId.trim() ? { locationId: locationId.trim() } : {}),
          },
          ...(externalItemId.trim() ? { externalItemId: externalItemId.trim() } : {}),
        }),
      });
    },
    onSuccess: (data) => {
      toast.success(`Publicado na Shopee (item ${data.externalItemId}).`);
      if (data.externalItemId) setExternalItemId(data.externalItemId);
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  if (shopeeStores.length === 0) {
    return (
      <Alert>
        <AlertTitle>Shopee</AlertTitle>
        <AlertDescription>
          Conecte uma loja Shopee em Minhas Lojas para publicar. Sem loja conectada não há consulta
          autenticada de atributos na API.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-medium">Publicar na Shopee</h2>
        <CardDescription>
          A Shopee exige image_id (upload), peso em KG, dimensões em CM, condição BR e logística
          habilitada. URLs de imagem são baixadas com proteção SSRF e convertidas em IDs.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="shopee-store">Loja</Label>
          <Select value={storeId} onValueChange={setStoreId}>
            <SelectTrigger id="shopee-store">
              <SelectValue placeholder="Selecione a loja" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {shopeeStores.map((store) => (
                  <SelectItem key={store.id} value={store.id}>
                    {store.shopName}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="shopee-category">Categoria (category_id)</Label>
            <Input
              id="shopee-category"
              value={categoryQuery}
              onChange={(event) => {
                setCategoryQuery(event.target.value);
                setCategoryId(event.target.value);
              }}
              placeholder="Ex.: 100017"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="shopee-price">Preço de venda (R$)</Label>
            <Input
              id="shopee-price"
              value={salePrice}
              onChange={(event) => setSalePrice(event.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="shopee-location">location_id do estoque (opcional)</Label>
            <Input
              id="shopee-location"
              value={locationId}
              onChange={(event) => setLocationId(event.target.value)}
              placeholder="Obrigatório se a loja usa multi-local"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="shopee-item">item_id existente (atualização)</Label>
            <Input
              id="shopee-item"
              value={externalItemId}
              onChange={(event) => setExternalItemId(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!attributesEnabled || attributesQuery.isFetching}
            onClick={() => void attributesQuery.refetch()}
          >
            {attributesQuery.isFetching ? (
              <Loader2 className="animate-spin" data-icon="inline-start" />
            ) : (
              <RefreshCw data-icon="inline-start" />
            )}
            Carregar atributos
          </Button>
        </div>

        {attributesQuery.isError ? (
          <Alert variant="destructive">
            <AlertTitle>Atributos</AlertTitle>
            <AlertDescription>{apiRequestErrorMessage(attributesQuery.error)}</AlertDescription>
          </Alert>
        ) : null}

        {requiredFields.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Atributos obrigatórios</h3>
            {requiredFields.map((field) => (
              <div key={field.id} className="space-y-1">
                <Label htmlFor={`shopee-attr-${field.id}`}>{field.label}</Label>
                {field.options.length > 0 ? (
                  <Select
                    value={attributeValues[field.id] ?? ""}
                    onValueChange={(value) =>
                      setAttributeValues((prev) => ({ ...prev, [field.id]: value }))
                    }
                  >
                    <SelectTrigger id={`shopee-attr-${field.id}`}>
                      <SelectValue placeholder="Selecione" />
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
                ) : (
                  <Input
                    id={`shopee-attr-${field.id}`}
                    value={attributeValues[field.id] ?? ""}
                    onChange={(event) =>
                      setAttributeValues((prev) => ({
                        ...prev,
                        [field.id]: event.target.value,
                      }))
                    }
                  />
                )}
              </div>
            ))}
          </div>
        ) : null}

        {optionalFields.length > 0 ? (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Atributos opcionais</summary>
            <div className="mt-3 space-y-3">
              {optionalFields.slice(0, 12).map((field) => (
                <div key={field.id} className="space-y-1">
                  <Label htmlFor={`shopee-opt-${field.id}`}>{field.label}</Label>
                  <Input
                    id={`shopee-opt-${field.id}`}
                    value={attributeValues[field.id] ?? ""}
                    onChange={(event) =>
                      setAttributeValues((prev) => ({
                        ...prev,
                        [field.id]: event.target.value,
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </details>
        ) : null}

        <Button
          type="button"
          disabled={publishMutation.isPending || !storeId || !(categoryId || categoryQuery).trim()}
          onClick={() => publishMutation.mutate()}
        >
          {publishMutation.isPending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : (
            <Upload data-icon="inline-start" />
          )}
          Publicar na Shopee
        </Button>
      </CardContent>
    </Card>
  );
}

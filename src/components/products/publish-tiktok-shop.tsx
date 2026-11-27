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
import type { SellerAttributeField } from "@/integrations/tiktok-shop/category-attributes";
import type { TikTokCategoryOption } from "@/integrations/tiktok-shop/categories";
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { ConnectedStore } from "@/schemas/products";

type PublishTikTokShopProps = {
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

type CategoriesResponse = {
  categories: TikTokCategoryOption[];
  categoryVersion?: string;
};

function salePriceToCents(value: string) {
  const [whole, decimals = ""] = value.replace(",", ".").split(".");
  return Number(whole) * 100 + Number(decimals.padEnd(2, "0"));
}

export function PublishTikTokShop({
  sessionId,
  productId,
  stores,
  defaultSalePrice,
}: PublishTikTokShopProps) {
  const tiktokStores = stores.filter((store) => store.channel === "tiktok_shop");
  const [storeId, setStoreId] = useState(tiktokStores[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [salePrice, setSalePrice] = useState(defaultSalePrice);
  const [warehouseId, setWarehouseId] = useState("");
  const [externalItemId, setExternalItemId] = useState("");
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>({});

  const categoriesEnabled = Boolean(storeId);
  const attributesEnabled = Boolean(storeId && categoryQuery.trim());

  const categoriesQuery = useQuery({
    queryKey: ["tiktok-categories", storeId, categorySearch],
    enabled: categoriesEnabled,
    queryFn: () =>
      requestApi<CategoriesResponse>(
        `/api/integracoes/tiktok_shop/categorias?storeId=${encodeURIComponent(storeId)}${
          categorySearch.trim()
            ? `&q=${encodeURIComponent(categorySearch.trim())}`
            : ""
        }`,
        { headers: { [sessionIdentityHeader]: sessionId } },
      ),
  });

  const attributesQuery = useQuery({
    queryKey: ["tiktok-category-attributes", storeId, categoryQuery],
    enabled: attributesEnabled,
    queryFn: () =>
      requestApi<AttributesResponse>(
        `/api/integracoes/tiktok_shop/atributos?storeId=${encodeURIComponent(storeId)}&categoryId=${encodeURIComponent(categoryQuery.trim())}`,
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
        publicationMetadata?: Record<string, unknown>;
      }>(`/api/produtos/${productId}/publicar`, {
        method: "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify({
          storeId,
          listingType: "tiktok_shop",
          categoryId: categoryId.trim() || categoryQuery.trim(),
          salePriceCents: salePriceToCents(salePrice),
          attributes,
          publicationMetadata: {
            ...(warehouseId.trim() ? { warehouseId: warehouseId.trim() } : {}),
          },
          ...(externalItemId.trim() ? { externalItemId: externalItemId.trim() } : {}),
        }),
      });
    },
    onSuccess: (data) => {
      toast.success(`Publicado no TikTok Shop (produto ${data.externalItemId}).`);
      if (data.externalItemId) setExternalItemId(data.externalItemId);
    },
    onError: (error) => toast.error(apiRequestErrorMessage(error)),
  });

  if (tiktokStores.length === 0) {
    return (
      <Alert>
        <AlertTitle>TikTok Shop</AlertTitle>
        <AlertDescription>
          Conecte uma loja TikTok Shop em Minhas Lojas para consultar categorias/atributos e
          publicar. Sem loja conectada não há consulta autenticada na API.
        </AlertDescription>
      </Alert>
    );
  }

  const activeCategory = categoryId.trim() || categoryQuery.trim();

  return (
    <Card>
      <CardHeader>
        <h2 className="text-base font-medium">Publicar no TikTok Shop</h2>
        <CardDescription>
          Categoria Brasil (v1), atributos obrigatórios, URI de imagem via upload e estoque
          INCREMENTAL por warehouse (sem FBT).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="tiktok-store">Loja</Label>
          <Select
            value={storeId}
            onValueChange={(value) => {
              setStoreId(value);
              setCategoryId("");
              setCategoryQuery("");
              setAttributeValues({});
            }}
          >
            <SelectTrigger id="tiktok-store">
              <SelectValue placeholder="Selecione a loja" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {tiktokStores.map((store) => (
                  <SelectItem key={store.id} value={store.id}>
                    {store.shopName}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="tiktok-category-search">Buscar categoria (folha)</Label>
          <div className="flex gap-2">
            <Input
              id="tiktok-category-search"
              value={categorySearch}
              onChange={(event) => setCategorySearch(event.target.value)}
              placeholder="Nome ou id"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={categoriesQuery.isFetching}
              onClick={() => void categoriesQuery.refetch()}
            >
              {categoriesQuery.isFetching ? (
                <Loader2 className="animate-spin" />
              ) : (
                <RefreshCw />
              )}
            </Button>
          </div>
          {categoriesQuery.data?.categories?.length ? (
            <Select
              value={categoryId || undefined}
              onValueChange={(value) => {
                setCategoryId(value);
                setCategoryQuery(value);
                setAttributeValues({});
              }}
            >
              <SelectTrigger id="tiktok-category-select">
                <SelectValue placeholder="Selecione uma categoria folha" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {categoriesQuery.data.categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.label} ({category.id})
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : null}
          {categoriesQuery.isError ? (
            <p className="text-sm text-destructive">
              {apiRequestErrorMessage(categoriesQuery.error)}
            </p>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="tiktok-category">Categoria selecionada</Label>
            <Input
              id="tiktok-category"
              value={activeCategory}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setCategoryQuery(event.target.value);
              }}
              placeholder="category_id"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tiktok-price">Preço de venda (R$)</Label>
            <Input
              id="tiktok-price"
              value={salePrice}
              onChange={(event) => setSalePrice(event.target.value)}
              inputMode="decimal"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tiktok-warehouse">warehouse_id (opcional)</Label>
            <Input
              id="tiktok-warehouse"
              value={warehouseId}
              onChange={(event) => setWarehouseId(event.target.value)}
              placeholder="seller warehouse (nunca FBT)"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tiktok-item">product_id existente (atualização)</Label>
            <Input
              id="tiktok-item"
              value={externalItemId}
              onChange={(event) => setExternalItemId(event.target.value)}
              placeholder="deixe vazio para criar"
            />
          </div>
        </div>

        {attributesQuery.isFetching ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Carregando atributos…
          </p>
        ) : null}
        {attributesQuery.isError ? (
          <p className="text-sm text-destructive">
            {apiRequestErrorMessage(attributesQuery.error)}
          </p>
        ) : null}

        {requiredFields.length > 0 ? (
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Atributos obrigatórios</h3>
            {requiredFields.map((field) => (
              <div key={field.id} className="space-y-2">
                <Label htmlFor={`tiktok-attr-${field.id}`}>{field.label}</Label>
                {field.options.length > 0 ? (
                  <Select
                    value={attributeValues[field.id] ?? ""}
                    onValueChange={(value) =>
                      setAttributeValues((prev) => ({ ...prev, [field.id]: value }))
                    }
                  >
                    <SelectTrigger id={`tiktok-attr-${field.id}`}>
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
                    id={`tiktok-attr-${field.id}`}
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
          <div className="space-y-3">
            <h3 className="text-sm font-medium">Atributos opcionais</h3>
            {optionalFields.slice(0, 8).map((field) => (
              <div key={field.id} className="space-y-2">
                <Label htmlFor={`tiktok-opt-${field.id}`}>{field.label}</Label>
                <Input
                  id={`tiktok-opt-${field.id}`}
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
        ) : null}

        <Button
          type="button"
          disabled={
            publishMutation.isPending
            || !storeId
            || !(categoryId.trim() || categoryQuery.trim())
          }
          onClick={() => publishMutation.mutate()}
        >
          {publishMutation.isPending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" />
          ) : (
            <Upload data-icon="inline-start" />
          )}
          Publicar no TikTok Shop
        </Button>
      </CardContent>
    </Card>
  );
}

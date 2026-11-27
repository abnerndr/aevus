"use client";

import { useMutation } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { useState } from "react";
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
import { apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { ConnectedStore } from "@/schemas/products";

type PublishMercadoLivreProps = {
  sessionId: string;
  productId: string;
  stores: readonly ConnectedStore[];
  defaultSalePrice: string;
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
  const [salePrice, setSalePrice] = useState(defaultSalePrice);
  const [warehouseStoreId, setWarehouseStoreId] = useState("");
  const [externalItemId, setExternalItemId] = useState("");

  const publish = useMutation({
    mutationFn: async () => {
      const publicationMetadata: Record<string, unknown> = {};
      if (warehouseStoreId.trim()) {
        publicationMetadata.warehouseStoreId = warehouseStoreId.trim();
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
          categoryId: categoryId.trim(),
          salePriceCents: salePriceToCents(salePrice),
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
          Conecte uma loja Mercado Livre em Minhas Lojas para publicar ou vincular este produto.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-lg font-semibold">Publicar no Mercado Livre</h2>
        <CardDescription>
          Usa o catálogo local. Contas com warehouse_management não enviam available_quantity —
          informe o depósito quando necessário.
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
        <div className="grid gap-2">
          <Label htmlFor="ml-warehouse">Depósito (warehouse_management)</Label>
          <Input
            id="ml-warehouse"
            value={warehouseStoreId}
            onChange={(event) => setWarehouseStoreId(event.target.value)}
            placeholder="store_id do depósito, se aplicável"
            autoComplete="off"
          />
        </div>
        <Button
          type="button"
          disabled={publish.isPending || !storeId || !categoryId.trim()}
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

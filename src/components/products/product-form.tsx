"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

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
import { Textarea } from "@/components/ui/textarea";
import { ApiRequestError, apiRequestErrorMessage, requestApi } from "@/lib/api-request";
import { sessionIdentityHeader } from "@/lib/auth/session-identity";
import type { FeeRule } from "@/schemas/fee-rules";
import type { GeneralPreferences } from "@/schemas/general-preferences";
import {
  productFormSchema,
  type ConnectedStore,
  type Product,
  type ProductFormInput,
  type ProductInput,
} from "@/schemas/products";

import { FeeRulesEditor } from "./fee-rules-editor";
import { centsToInput } from "./format";
import { PricingSimulator } from "./pricing-simulator";
import { PublishMercadoLivre } from "./publish-mercado-livre";
import { PublishShopee } from "./publish-shopee";
import { PublishTikTokShop } from "./publish-tiktok-shop";
import { feeRuleQueryKeys, preferencesQueryKey, productQueryKeys } from "./product-query";

const emptyProduct: ProductFormInput = {
  sku: "",
  title: "",
  description: "",
  costPrice: "",
  basePrice: "",
  stock: "0",
  ncm: "",
  origin: "",
  weightG: "",
  lengthCm: "",
  widthCm: "",
  heightCm: "",
  images: "",
};

function toFormValues(product: Product): ProductFormInput {
  return {
    sku: product.sku,
    title: product.title,
    description: product.description ?? "",
    costPrice: centsToInput(product.costPriceCents),
    basePrice: centsToInput(product.basePriceCents),
    stock: String(product.stock),
    ncm: product.ncm ?? "",
    origin: product.origin ?? "",
    weightG: product.weightG == null ? "" : String(product.weightG),
    lengthCm: product.dimensions ? String(product.dimensions.lengthCm) : "",
    widthCm: product.dimensions ? String(product.dimensions.widthCm) : "",
    heightCm: product.dimensions ? String(product.dimensions.heightCm) : "",
    images: product.images.join("\n"),
  };
}

function ProductFields({
  sessionId,
  stores,
  productId,
  initial,
}: {
  sessionId: string;
  stores: readonly ConnectedStore[];
  productId?: string;
  initial: ProductFormInput;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [feeRulesOpen, setFeeRulesOpen] = useState(false);
  const form = useForm<ProductFormInput, unknown, ProductInput>({
    resolver: zodResolver(productFormSchema),
    defaultValues: initial,
    mode: "onChange",
  });
  const watched = useWatch({
    control: form.control,
    name: ["costPrice", "basePrice", "weightG", "lengthCm", "widthCm", "heightCm"],
  });
  const preferences = useQuery({
    queryKey: preferencesQueryKey(sessionId),
    queryFn: ({ signal }) => requestApi<GeneralPreferences>("/api/configuracoes", {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
  });
  const rules = useQuery({
    queryKey: feeRuleQueryKeys.list(sessionId),
    queryFn: ({ signal }) => requestApi<FeeRule[]>("/api/regras-de-taxas", {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
  });
  const save = useMutation({
    mutationFn: (data: ProductInput) => requestApi<Product>(
      productId ? `/api/produtos/${productId}` : "/api/produtos",
      {
        method: productId ? "PUT" : "POST",
        headers: { [sessionIdentityHeader]: sessionId },
        body: JSON.stringify(data),
      },
    ),
    onSuccess: async (product) => {
      await queryClient.invalidateQueries({ queryKey: productQueryKeys.all(sessionId) });
      queryClient.setQueryData(productQueryKeys.detail(sessionId, product.id), product);
      toast.success(productId ? "Produto atualizado." : "Produto cadastrado.");
      router.push("/produtos");
      router.refresh();
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.status === 401) {
        queryClient.clear();
        window.location.replace("/login");
        return;
      }
      if (error instanceof ApiRequestError && error.status === 409) {
        form.setError("sku", { message: apiRequestErrorMessage(error) });
        return;
      }
      form.setError("root.server", { message: apiRequestErrorMessage(error) });
    },
  });

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <Card>
        <CardHeader>
          <h2 className="text-lg font-semibold">
            {productId ? "Editar produto" : "Novo produto"}
          </h2>
          <CardDescription>
            SKU, estoque, NCM e preços validam no formulário e gravam no contrato da API.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form className="grid gap-5" noValidate onSubmit={form.handleSubmit((data) => save.mutate(data))}>
              <fieldset className="grid gap-5" disabled={save.isPending}>
                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField control={form.control} name="title" render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Nome</FormLabel>
                      <FormControl>
                        <Input {...field} autoComplete="off" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="sku" render={({ field }) => (
                    <FormItem>
                      <FormLabel>SKU</FormLabel>
                      <FormControl>
                        <Input {...field} autoComplete="off" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="stock" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Estoque</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="costPrice" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Preço de custo (R$)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="basePrice" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Preço de venda (R$)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                </div>

                <FormField control={form.control} name="description" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Descrição</FormLabel>
                    <FormControl>
                      <Textarea {...field} rows={4} />
                    </FormControl>
                    <FormMessage role="alert" />
                  </FormItem>
                )} />

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField control={form.control} name="ncm" render={({ field }) => (
                    <FormItem>
                      <FormLabel>NCM</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" placeholder="8 dígitos" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="origin" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Origem</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="weightG" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Peso (g)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="lengthCm" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Comprimento (cm)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="widthCm" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Largura (cm)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="heightCm" render={({ field }) => (
                    <FormItem>
                      <FormLabel>Altura (cm)</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="decimal" />
                      </FormControl>
                      <FormMessage role="alert" />
                    </FormItem>
                  )} />
                </div>

                <FormField control={form.control} name="images" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Imagens</FormLabel>
                    <FormControl>
                      <Textarea {...field} placeholder="Uma URL por linha" rows={3} />
                    </FormControl>
                    <FormDescription>Informe até 20 URLs válidas.</FormDescription>
                    <FormMessage role="alert" />
                  </FormItem>
                )} />

                {form.formState.errors.root?.server?.message && (
                  <p className="text-sm text-destructive" role="alert">
                    {form.formState.errors.root.server.message}
                  </p>
                )}

                <div className="flex flex-wrap gap-3">
                  <Button type="submit">
                    {save.isPending
                      ? "Salvando…"
                      : productId
                        ? "Salvar alterações"
                        : "Cadastrar produto"}
                  </Button>
                  <Button asChild type="button" variant="outline">
                    <Link href="/produtos">Cancelar</Link>
                  </Button>
                </div>
              </fieldset>
            </form>
          </Form>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <PricingSimulator
          minimumMarginBps={preferences.data?.minimumMarginBps ?? 0}
          onOpenFeeRules={() => setFeeRulesOpen(true)}
          rules={rules.data ?? []}
          sessionId={sessionId}
          stores={stores}
          taxRateBps={preferences.data?.defaultTaxRateBps ?? 0}
          values={{
            costPrice: watched[0] ?? "",
            salePrice: watched[1] ?? "",
            weightG: watched[2] ?? "",
            lengthCm: watched[3] ?? "",
            widthCm: watched[4] ?? "",
            heightCm: watched[5] ?? "",
          }}
        />
        {productId ? (
          <>
            <PublishMercadoLivre
              defaultSalePrice={watched[1] ?? ""}
              productId={productId}
              sessionId={sessionId}
              stores={stores}
            />
            <PublishShopee
              defaultSalePrice={watched[1] ?? ""}
              productId={productId}
              sessionId={sessionId}
              stores={stores}
            />
            <PublishTikTokShop
              defaultSalePrice={watched[1] ?? ""}
              productId={productId}
              sessionId={sessionId}
              stores={stores}
            />
          </>
        ) : null}
      </div>

      <Dialog onOpenChange={setFeeRulesOpen} open={feeRulesOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Regras de taxa</DialogTitle>
            <DialogDescription>
              Ajuste o fallback usado pelo simulador. Exemplos permanecem somente leitura.
            </DialogDescription>
          </DialogHeader>
          <FeeRulesEditor compact sessionId={sessionId} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ProductForm({
  sessionId,
  stores,
  productId,
}: {
  sessionId: string;
  stores: readonly ConnectedStore[];
  productId?: string;
}) {
  const product = useQuery({
    enabled: Boolean(productId),
    queryKey: productQueryKeys.detail(sessionId, productId ?? "new"),
    queryFn: ({ signal }) => requestApi<Product>(`/api/produtos/${productId}`, {
      signal,
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });

  if (productId && product.isPending) {
    return <p className="text-muted-foreground" role="status">Carregando produto…</p>;
  }

  if (productId && product.isError) {
    return (
      <div className="space-y-3">
        <p className="text-destructive" role="alert">{apiRequestErrorMessage(product.error)}</p>
        <Button asChild variant="outline"><Link href="/produtos">Voltar à listagem</Link></Button>
      </div>
    );
  }

  return (
    <ProductFields
      initial={product.data ? toFormValues(product.data) : emptyProduct}
      key={product.data?.id ?? "new"}
      productId={productId}
      sessionId={sessionId}
      stores={stores}
    />
  );
}

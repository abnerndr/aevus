"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageOpen, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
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
import type { Product } from "@/schemas/products";

import { productQueryKeys } from "./product-query";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function ProductList({ sessionId }: { sessionId: string }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [stock, setStock] = useState("all");
  const deferredSearch = useDeferredValue(search.trim());
  const queryKey = productQueryKeys.list(sessionId, deferredSearch, stock);
  const products = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestApi<Product[]>(
      `/api/produtos?q=${encodeURIComponent(deferredSearch)}&stock=${stock}`,
      { signal, headers: { [sessionIdentityHeader]: sessionId } },
    ),
    retry: (count, error) => count < 1 && !(error instanceof ApiRequestError && error.status < 500),
  });
  const deletion = useMutation({
    mutationFn: (id: string) => requestApi<{ id: string }>(`/api/produtos/${id}`, {
      method: "DELETE",
      headers: { [sessionIdentityHeader]: sessionId },
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: productQueryKeys.all(sessionId) });
      toast.success("Produto excluído.");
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

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row">
          <label className="relative max-w-md flex-1">
            <span className="sr-only">Buscar produtos</span>
            <Search aria-hidden="true" className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
            <Input
              aria-label="Buscar produtos"
              className="pl-8"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar por nome ou SKU"
              value={search}
            />
          </label>
          <Select onValueChange={setStock} value={stock}>
            <SelectTrigger aria-label="Filtrar por estoque" className="w-full sm:w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">Todo o estoque</SelectItem>
                <SelectItem value="in_stock">Com estoque</SelectItem>
                <SelectItem value="out_of_stock">Sem estoque</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <Button asChild size="lg">
          <Link href="/produtos/novo"><Plus data-icon="inline-start" />Novo produto</Link>
        </Button>
      </div>

      <Card>
        <CardContent>
          {products.isPending ? (
            <p className="py-8 text-center text-muted-foreground" role="status">Carregando produtos…</p>
          ) : products.isError ? (
            <div className="flex flex-col items-start gap-3 py-6">
              <p className="text-destructive" role="alert">{apiRequestErrorMessage(products.error)}</p>
              <Button onClick={() => void products.refetch()} variant="outline">Tentar novamente</Button>
            </div>
          ) : products.data.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><PackageOpen /></EmptyMedia>
                <EmptyTitle>Nenhum produto encontrado</EmptyTitle>
                <EmptyDescription>
                  {search || stock !== "all"
                    ? "Ajuste a busca ou o filtro para encontrar outros produtos."
                    : "Cadastre seu primeiro produto para iniciar o catálogo."}
                </EmptyDescription>
              </EmptyHeader>
              {!search && stock === "all" && (
                <EmptyContent>
                  <Button asChild><Link href="/produtos/novo">Cadastrar produto</Link></Button>
                </EmptyContent>
              )}
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produto</TableHead>
                  <TableHead>SKU</TableHead>
                  <TableHead>Preço</TableHead>
                  <TableHead>Estoque</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.data.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="max-w-64 whitespace-normal font-medium">{product.title}</TableCell>
                    <TableCell>{product.sku}</TableCell>
                    <TableCell>{currency.format(product.basePriceCents / 100)}</TableCell>
                    <TableCell>
                      <Badge variant={product.stock > 0 ? "secondary" : "outline"}>
                        {product.stock > 0 ? `${product.stock} unidades` : "Sem estoque"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/produtos/${product.id}/editar`}>Editar</Link>
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button size="sm" variant="destructive">Excluir</Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Excluir {product.title}?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Produtos presentes em pedidos históricos não podem ser excluídos.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction
                                disabled={deletion.isPending}
                                onClick={() => deletion.mutate(product.id)}
                                variant="destructive"
                              >
                                {deletion.isPending ? "Excluindo…" : "Excluir produto"}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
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

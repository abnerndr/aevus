# Pedidos e baixa de estoque

A tela `/pedidos` reúne os pedidos importados de Mercado Livre, Shopee e TikTok Shop no mesmo formato. Use os filtros de canal e status; abra o detalhe para ver itens, comprador/destinatário, taxas, frete/desconto e o lucro real.

## Lucro real

O lucro só é exibido como **Lucro real** quando a taxa do marketplace (`marketplaceFeeCents`) e o custo de todos os itens (`unitCostCents`) são conhecidos:

`total − taxa − custo dos itens`

Se a taxa ou o custo for `null`, a interface mostra **Lucro indisponível** com o motivo. Valores nulos **não** viram zero.

O custo unitário é fotografado no item do pedido (histórico para o [dashboard](./dashboard.md)). Datas `providerCreatedAt` / `providerUpdatedAt` do canal são preservadas e alimentam o filtro de período do resumo.

## Confirmar venda

O botão **Confirmar venda e baixar estoque** só aparece quando o status do provedor está no mapa explícito de venda confirmada:

| Canal | Status aceitos |
| --- | --- |
| Mercado Livre | `paid`, `confirmed`, `ready_to_ship`, `partially_paid`, `shipped`, `delivered` |
| Shopee | `READY_TO_SHIP`, `PROCESSED`, `SHIPPED`, `COMPLETED`, `INVOICE_PENDING` |
| TikTok Shop | `AWAITING_SHIPMENT`, `PARTIALLY_SHIPPING`, `AWAITING_COLLECTION`, `IN_TRANSIT`, `DELIVERED`, `COMPLETED` |

A confirmação:

1. Trava o pedido com `SELECT … FOR UPDATE`.
2. Vincula itens ao catálogo pelo anúncio (`storeId` + `externalItemId`) se ainda faltava mapeamento.
3. Soma quantidades por produto e decrementa o estoque interno atomicamente (`stock >= quantidade`).
4. Marca `orders.stockAppliedAt` só se todos os passos acima passarem.
5. Enfileira sincronização absoluta nos **outros** canais vinculados (não no canal da venda).

Falhas parciais (item sem vínculo, estoque insuficiente, status não confirmado) **não** gravam `stockAppliedAt` — o pedido permanece retentável. Mensagens vêm em português com quantidade disponível/necessária ou lista dos itens sem mapeamento.

Confirmações concorrentes do mesmo pedido: apenas uma ganha o claim. Pedidos diferentes que compartilham o mesmo SKU competem no estoque interno; o perdedor recebe `ESTOQUE_INSUFICIENTE` sem marcar `stockAppliedAt`.

## Sincronização entre canais

Após a baixa interna, cada anúncio de **outro** canal recebe:

- `stockSyncDesiredQuantity` = estoque interno atual
- `stockSyncVersion` incrementado
- `stockSyncStatus` = `pending` (ou `error` se a chamada falhar)

A chamada de rede (`adapter.syncStock`) ocorre **depois** do commit da transação — a transação do banco não fica aberta sobre HTTP do marketplace.

### Semântica do canal da venda

O marketplace da venda já ajustou o próprio inventário ao registrar o pedido. A Aevus **não** reenvia estoque para a loja de origem daquele pedido, evitando corrida com depósitos gerenciados pelo provedor (ex.: `warehouse_management` no ML, warehouses FBT no TikTok). Os demais canais recebem a quantidade absoluta desejada do catálogo interno.

Depósitos gerenciados pelo provedor continuam exigindo metadados corretos no anúncio (`publicationMetadata`); falhas ficam em `stockSyncError` com botão **Tentar de novo** no detalhe do pedido. O retry sempre lê o `products.stock` atual e sobe a versão — uma conclusão atrasada de versão antiga **não** marca `synced` nem deixa inventário maior obsoleto.

## Cancelamentos e devoluções

T11 **não** restaura estoque automaticamente quando o status muda para cancelado/devolvido. Status de cancelamento/retorno conhecidos (ex.: ML `cancelled`, Shopee `CANCELLED`/`IN_CANCEL`, TikTok `CANCELLED`) apenas impedem nova confirmação de venda. A reposição de inventário após cancelamento/devolução fica para o fluxo fiscal/operacional futuro para não reintroduzir estoque sem regra de negócio explícita.

## NF-e

No detalhe do pedido: **Emitir NF-e**, status (processando/autorizada/rejeitada), mensagens da SEFAZ em português, links de XML/DANFE e **Reenviar ao marketplace**. Há emissão em lote na lista. A referência Focus (`provider_ref`) é gravada antes da chamada; timeout ambíguo consulta a mesma ref. Homologação Focus não sobe XML aos marketplaces de produção. Guia completo: [focus-nfe.md](./focus-nfe.md).

## APIs

| Rota | Comportamento |
| --- | --- |
| `GET /api/pedidos?channel=&status=` | Lista padronizada; devolve `x-aevus-session-id`. |
| `GET /api/pedidos/:id` | Detalhe com itens, partes, lucro, NF-e e erros de sync. |
| `POST /api/pedidos/:id/confirmar-venda` | Exige identidade de sessão; claim + baixa + fila de sync. |
| `POST /api/pedidos/sincronizar-estoque` | Body `{ listingId? }`: retry de um anúncio ou flush dos pendentes. |
| `POST /api/pedidos/:id/emitir-nfe` | Emite NF-e modelo 55 via Focus (sessão + identidade). |
| `POST /api/pedidos/emitir-nfe-lote` | Body `{ orderIds }`; preserva falha por pedido. |
| `POST /api/pedidos/:id/nfe/cancelar` | Cancela NF-e autorizada conforme elegibilidade do provedor. |
| `POST /api/pedidos/:id/nfe/reenviar-marketplace` | Retry manual do envio da NF-e autorizada. |

Importação continua nas rotas por canal (`…/importar-pedidos` e webhook ML), sempre via `upsertNormalizedOrder`.

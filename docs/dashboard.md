# Dashboard resumido

A home `/` mostra cards de resumo alimentados por `GET /api/dashboard?period=7|30|90`.

## Fonte dos números

Os totais usam os **mesmos pedidos** da tabela `/pedidos` (tabela `orders` do dono autenticado). O filtro de período olha a data do canal (`providerCreatedAt`), não o horário de importação (`createdAt`). Pedidos sem data do provedor ficam fora do período.

Fuso usado nas legendas e nos limites: **America/Sao_Paulo**. A janela é rolante: exatamente 7, 30 ou 90 × 24 horas até o instante da consulta.

## O que entra no faturamento

Só entram status canônicos de venda confirmada (os mesmos de “Confirmar venda” em [pedidos.md](./pedidos.md)). Cancelados, devoluções e não pagos **não** entram no faturamento bruto nem nas taxas.

| Card | Regra |
| --- | --- |
| Faturamento bruto | Soma de `totalAmountCents` dos pedidos elegíveis no período |
| Taxas por canal | Soma de `marketplaceFeeCents` conhecidos; pedidos com taxa `null` aparecem como “sem taxa” |
| Lucro líquido estimado | Soma do lucro só quando taxa **e** custo dos itens são conhecidos; senão o rótulo avisa cobertura incompleta |
| NF-e pendentes | Pedidos elegíveis sem NF-e autorizada (autorização SEFAZ) vs autorizadas ainda sem entrega ao marketplace (`pending` / `scheduled` / `failed` / `blocked_homolog`) |
| Estoque baixo | Produtos do catálogo com `stock <= 5` (limite fixo documentado na UI) |

Valores nulos de taxa, custo ou imposto **não** viram zero. O lucro do card é sempre rotulado como **estimado**.

## Consistência e joins

Custos são agregados por pedido (`sum(unit_cost * qty)`), com `NULL` se qualquer linha tiver custo desconhecido. A NF-e ativa é a apontada por `orders.invoice_id` — tentativas extras na tabela `invoices` não duplicam faturamento.

## API e sessão

| Rota | Comportamento |
| --- | --- |
| `GET /api/dashboard?period=7\|30\|90` | Resumo do dono da sessão; devolve `x-aevus-session-id` |

A UI inclui o `sessionId` nas chaves do TanStack Query e no cabeçalho `x-aevus-session-id`, no mesmo padrão de pedidos e preferências.

## Como conferir

1. Importe pedidos nas integrações com datas do canal recentes.
2. Abra `/` e alterne 7 / 30 / 90 dias — skeletons aparecem no carregamento.
3. Some na tela de pedidos os totais elegíveis do mesmo recorte; o faturamento bruto deve bater.
4. Produtos com 5 unidades ou menos aparecem no alerta de estoque baixo.

# Integrações e Minhas Lojas

A tela `/integracoes` centraliza Mercado Livre, Shopee e TikTok Shop. Cada card mostra o status (**Conectado**, **Desconectado**, **Pendente** ou **Erro**), os botões **Conectar Loja** e **Testar Conexão**, e o guia passo a passo do canal.

## Contrato comum

Todos os canais implementam `MarketplaceAdapter` em `src/integrations` com:

- `connect`, `refreshToken`
- `calculateFees`
- `publishProduct`, `syncStock`
- `fetchOrders`, `uploadInvoice`
- `testConnection`

Pastas plugáveis: `src/integrations/mercadolivre`, `shopee`, `tiktok-shop`. Os adapters de **Mercado Livre** (T08), **Shopee** (T09) e **TikTok Shop** (T10) estão disponíveis (`available: true`) com OAuth, publicação, estoque e importação — nunca sucesso simulado sem adapter.

Pedidos normalizados carregam comprador/destinatário (quando o provedor envia), linhas com IDs estáveis, quantidades/preços, totais/desconto/frete, status e timestamps originais, e `metadata` com campos do provedor (shipment IDs, order_sn/invoice_data, shop_cipher/package/order IDs). Campos desconhecidos não são inventados como `null`.

## Credenciais

Uma única tabela `marketplace_credentials` por loja. Tokens vão criptografados com `credential-crypto`. Extras sensíveis (ex.: `shopId` da Shopee, `shopCipher` do TikTok) entram no envelope JSON criptografado do access token, sem tabela duplicada por canal. A API pública de integrações nunca devolve tokens nem extras.

## Logs (`sync_logs`)

`writeSyncLog` grava apenas resumos allowlisted (`actionId`, IDs externos, quantidades, status HTTP etc.) e mensagens de erro já redigidas (sem Bearer/tokens/códigos de callback, CPF/CNPJ completos, endereço completo ou XML). A listagem é filtrada por `ownerId` da sessão.

## Seam do simulador de taxas → cotação ao vivo

O simulador de produtos (T06) já aceita `MarketplaceFeeQuote`. Quando um adapter estiver disponível:

1. Carregue a loja conectada e as credenciais descriptografadas.
2. Chame `quoteMarketplaceFees` em `@/integrations/fee-quote-seam` com o mesmo `PricingContext` e preço da simulação.
3. Passe a cotação para `calculatePricing` / `suggestPrice`.
4. Se o adapter estiver indisponível ou a cotação falhar, mantenha o fallback das regras configuradas — não invente cotação ao vivo.

A Shopee nesta versão não oferece cotação de taxa via OpenAPI (`SHOPEE_COTACAO_INDISPONIVEL`); o TikTok Shop tampouco (`TIKTOK_COTACAO_INDISPONIVEL`). O simulador deve usar a regra configurada nesses canais.

## Guias por canal

Os mesmos fatos do modal do painel estão em:

- [Mercado Livre](integracoes/mercado-livre.md)
- [Shopee](integracoes/shopee.md)
- [TikTok Shop](integracoes/tiktok-shop.md)

Pedidos unificados, confirmação de venda e baixa de estoque: veja [Pedidos](pedidos.md). Visão geral das camadas: [Arquitetura](arquitetura.md).

## APIs

| Rota | Comportamento |
| --- | --- |
| `GET /api/integracoes?logs=1` | Cards públicos + logs do dono; devolve `x-aevus-session-id`. |
| `POST /api/integracoes/:channel/conectar` | Exige identidade de sessão; ML/Shopee/TikTok devolvem `authorizationUrl` (ou 503 se credenciais ausentes). |
| `GET /api/integracoes/mercado_livre/callback` | Consome `state` de uso único, troca o `code`, criptografa tokens e redireciona para Minhas Lojas. |
| `GET /api/integracoes/shopee/callback` | Consome `state`, exige `code` + `shop_id`, troca token com assinatura pública e redireciona. |
| `GET /api/integracoes/tiktok_shop/callback` | Consome `state`, troca `code` com `grant_type=authorized_code`, obtém `shop_cipher` e redireciona. |
| `GET /api/integracoes/shopee/atributos` | Atributos obrigatórios da categoria (loja conectada). |
| `GET /api/integracoes/tiktok_shop/atributos` | Atributos obrigatórios da categoria TikTok (v1 BR). |
| `GET /api/integracoes/tiktok_shop/categorias` | Categorias folha TikTok (v1 BR). |
| `POST /api/integracoes/shopee/importar-pedidos` | Importa página de pedidos e faz upsert idempotente. |
| `POST /api/integracoes/tiktok_shop/importar-pedidos` | Importa pedidos TikTok por janela de tempo + upsert compartilhado. |
| `POST /api/integracoes/:channel/testar` | Exige identidade; valida adapter/credenciais sem fake success. |
| `POST /api/integracoes/:channel/cotacao` | Cotação ao vivo via fee-quote-seam (ML); Shopee/TikTok falha honesta → regra configurada. |
| `POST /api/produtos/:id/publicar` | Publica/vincula anúncio ML, Shopee ou TikTok a partir do catálogo local. |
| `POST /api/webhooks/mercado-livre` | Gatilho `orders_v2` (allowlist `/orders/{id}` + fetch canônico). |

Mutações autenticadas exigem origem igual a `APP_URL` e `x-aevus-session-id`.

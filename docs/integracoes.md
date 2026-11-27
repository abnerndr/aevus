# Integrações e Minhas Lojas

A tela `/integracoes` centraliza Mercado Livre, Shopee e TikTok Shop. Cada card mostra o status (**Conectado**, **Desconectado**, **Pendente** ou **Erro**), os botões **Conectar Loja** e **Testar Conexão**, e o guia passo a passo do canal.

## Contrato comum

Todos os canais implementam `MarketplaceAdapter` em `src/integrations` com:

- `connect`, `refreshToken`
- `calculateFees`
- `publishProduct`, `syncStock`
- `fetchOrders`, `uploadInvoice`
- `testConnection`

Pastas plugáveis: `src/integrations/mercadolivre`, `shopee`, `tiktok-shop`. Enquanto o adapter concreto não existir (T08–T10), `available` permanece `false` e as APIs devolvem `ADAPTER_INDISPONIVEL` com mensagem em português — nunca sucesso simulado.

Pedidos normalizados carregam comprador/destinatário (quando o provedor envia), linhas com IDs estáveis, quantidades/preços, totais/desconto/frete, status e timestamps originais, e `metadata` com campos do provedor (shipment IDs, order_sn/invoice_data, shop_cipher/package/order IDs). Campos desconhecidos não são inventados como `null`.

## Credenciais

Uma única tabela `marketplace_credentials` por loja. Tokens vão criptografados com `credential-crypto`. Extras sensíveis (ex.: `shopCipher` do TikTok) entram no envelope JSON criptografado do access token, sem tabela duplicada por canal. A API pública de integrações nunca devolve tokens nem extras.

## Logs (`sync_logs`)

`writeSyncLog` grava apenas resumos allowlisted (`actionId`, IDs externos, quantidades, status HTTP etc.) e mensagens de erro já redigidas (sem Bearer/tokens/códigos de callback, CPF/CNPJ completos, endereço completo ou XML). A listagem é filtrada por `ownerId` da sessão.

## Seam do simulador de taxas → cotação ao vivo

O simulador de produtos (T06) já aceita `MarketplaceFeeQuote`. Quando um adapter estiver disponível:

1. Carregue a loja conectada e as credenciais descriptografadas.
2. Chame `quoteMarketplaceFees` em `@/integrations/fee-quote-seam` com o mesmo `PricingContext` e preço da simulação.
3. Passe a cotação para `calculatePricing` / `suggestPrice`.
4. Se o adapter estiver indisponível ou a cotação falhar, mantenha o fallback das regras configuradas — não invente cotação ao vivo.

## Guias por canal

Os mesmos fatos do modal do painel estão em:

- [Mercado Livre](integracoes/mercado-livre.md)
- [Shopee](integracoes/shopee.md)
- [TikTok Shop](integracoes/tiktok-shop.md)

## APIs

| Rota | Comportamento |
| --- | --- |
| `GET /api/integracoes?logs=1` | Cards públicos + logs do dono; devolve `x-aevus-session-id`. |
| `POST /api/integracoes/:channel/conectar` | Exige identidade de sessão; hoje 503 se adapter indisponível. |
| `POST /api/integracoes/:channel/testar` | Exige identidade; valida adapter/credenciais sem fake success. |

Mutações autenticadas exigem origem igual a `APP_URL` e `x-aevus-session-id`.

# TikTok Shop

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

## Pré-requisitos

- Loja TikTok Shop Brasil ativa.
- Aplicativo/serviço **SELLER** no Partner Center (não use fluxo de creator).
- `app_key` e `app_secret` apenas no servidor, com redirect autorizado.

## Permissões

- `seller.product.write` e leitura de categorias/atributos.
- Atualização de inventário por warehouse (modo incremental).
- `seller.order.info` para listagem e detalhe de pedidos.
- `seller.fulfillment.basic` para upload de invoice XML com `shop_cipher`.

## Passos

1. **Confirme o serviço SELLER** — autorização de vendedor; troca de token em `auth.tiktok-shops.com`.
2. **Preserve o shop_cipher** — extras criptografados junto das credenciais da loja, sem tabela duplicada.
3. **Assinatura das chamadas** — HMAC-SHA256, timestamp em segundos e `x-tts-access-token` (T10).
4. **Teste antes de operar** — **Testar Conexão** nunca marca sucesso enquanto o adapter estiver indisponível.

O adapter concreto entra na T10. Até lá, conectar/testar retornam indisponibilidade acionável.

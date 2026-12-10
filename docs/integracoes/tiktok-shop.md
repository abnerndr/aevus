# TikTok Shop

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

## Escopo desta versão

- OAuth **SELLER** no Partner Center com `service_id` (nunca fluxo de creator / `user_type` misturado).
- Troca de token em `auth.tiktok-shops.com` com `grant_type=authorized_code`; refresh com `grant_type=refresh_token`.
- `shop_cipher` obtido via authorized shops e persistido nos extras criptografados da loja.
- Assinatura HMAC-SHA256: path + query ordenada (sem `sign`/`access_token`) + body bruto; timestamp em **segundos**; header `x-tts-access-token`.
- Publicação/edição com categoria Brasil **v1**, atributos obrigatórios, `main_images` com URI de upload, warehouse + SKU.
- Estoque com `sku_warehouse_stock_update_mode=INCREMENTAL` (não apaga outros warehouses); **nunca** FBT.
- `idempotency_key` estável persistido em `product_listings` entre retries de create; IDs de produto/SKU como **string**.
- Importação de pedidos por janelas de tempo do provedor; preserva recipient/payment/package IDs e status bruto.
- Upload de NF-e: `POST /fulfillment/202502/invoice/upload` com `package_id`, `order_ids`, `file_type=XML` e Base64; inspeciona erros por invoice mesmo com `code=0`.

## Testes locais × homologação ao vivo

| Ambiente | O que valida | Credenciais TikTok |
| --- | --- | --- |
| Local (CI/dev) | Assinatura HMAC com vetores fixos, contratos HTTP mockados, OAuth state, upsert de pedidos | **Não** usa `TIKTOK_SHOP_APP_KEY` real; fixtures/mocks |
| Homologação ao vivo | Autorização real Partner Center, primeiro produto e importação | App da plataforma + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de credenciais e URL pública — **não** afirmar sucesso de Partner Center sem essas provas.

## Operador da plataforma (uma vez)

1. Cadastre **um** serviço/app **SELLER** no [Partner Center](https://partner.tiktokshop.com/) (não use app de creator).
2. Defina no servidor:
   - `TIKTOK_SHOP_APP_KEY`
   - `TIKTOK_SHOP_APP_SECRET`
   - `TIKTOK_SHOP_SERVICE_ID`
   - `APP_URL` (callback = `{APP_URL}/api/integracoes/tiktok_shop/callback`)
   - Opcional: `TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD=true` com XML de produção
3. Autorize o redirect URI e escopos: `seller.product.write`, categorias/atributos, inventário, `seller.order.info`, `seller.fulfillment.basic`.

Documentação: [Open API](https://partner.tiktokshop.com/docv2/page/64f199ce296ef602e890ec79), [autorização do vendedor](https://partner.tiktokshop.com/docv2/page/650aa339f1933e02b46e2b9a).

## Vendedor (no painel)

### Pré-requisitos

1. Loja TikTok Shop Brasil ativa.
2. Acesso para autorizar o serviço SELLER da plataforma.
3. App da plataforma já configurado — **não** configure `app_key`/`service_id` por loja.

### Permissões solicitadas

- Produto e categorias (v1 BR).
- Inventário por warehouse (INCREMENTAL; nunca FBT).
- Pedidos (`seller.order.info`).
- Fulfillment / invoice XML (`seller.fulfillment.basic`).

### Passo a passo

1. Em **Integrações**, abra o card TikTok Shop → **Guia passo a passo**.
2. Clique em **Conectar Loja** e autorize no Partner Center (`service_id` da plataforma).
3. O Aevus troca com `grant_type=authorized_code`, obtém `shop_cipher`, criptografa tokens e marca **Conectada**.
4. Use **Testar Conexão**.
5. Em **Editar produto**, **Publicar no TikTok Shop** (categoria folha v1, atributos, warehouse não FBT).
6. Use **Importar pedidos** no card quando precisar puxar o histórico recente.

## Segurança e falhas

- Fetch de imagens no servidor rejeita hosts privados/loopback (SSRF).
- Respostas `code=0` com `data.errors` / `extra_errors` / falhas por invoice são tratadas como **falha**.
- Cotação de taxas: `TIKTOK_COTACAO_INDISPONIVEL` → use a regra configurada (fallback honesto).
- Logs gravam resumos redigidos (sem tokens, XML completo ou documentos).

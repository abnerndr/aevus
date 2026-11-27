# TikTok Shop

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes` (Minhas Lojas).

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
| Homologação ao vivo | Autorização real Partner Center, primeiro produto e importação | App real + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de credenciais e URL pública — **não** afirmar sucesso de Partner Center sem essas provas.

## Pré-requisitos (Brasil)

1. Loja TikTok Shop Brasil ativa.
2. Serviço/app **SELLER** no [Partner Center](https://partner.tiktokshop.com/) (não use app de creator).
3. Variáveis no servidor (nunca no navegador):
   - `TIKTOK_SHOP_APP_KEY`
   - `TIKTOK_SHOP_APP_SECRET`
   - `TIKTOK_SHOP_SERVICE_ID`
   - `APP_URL` (origem pública; callback = `{APP_URL}/api/integracoes/tiktok_shop/callback`)
   - Opcional: `TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD=true` apenas com XML autorizado de produção
4. Redirect URI autorizado no Partner Center exatamente igual ao callback do Aevus.
5. Escopos mínimos: `seller.product.write`, leitura de categorias/atributos, inventário, `seller.order.info`, `seller.fulfillment.basic`.

## Passo a passo

1. **Cadastre o app SELLER** no Partner Center e copie `app_key`, `app_secret` e `service_id` para o servidor.
2. **Ative os escopos** de produto, estoque, pedidos e fulfillment (invoice).
3. **Configure o callback** exatamente como `{APP_URL}/api/integracoes/tiktok_shop/callback`.
4. Em **Minhas Lojas**, abra o card TikTok Shop → **Conectar Loja**.
5. Autorize a loja no fluxo oficial (`service_id` + `state`); o callback devolve `code`.
6. O Aevus troca com `grant_type=authorized_code`, obtém `shop_cipher` das lojas autorizadas, criptografa tokens e marca a loja **Conectada**.
7. Use **Testar Conexão**.
8. Em **Editar produto**, **Publicar no TikTok Shop**: categoria folha (v1), atributos, warehouse (não FBT).
9. Use **Importar pedidos** no card da loja (paginação por `page_token` + janela de tempo).
10. Envio de NF-e (quando habilitado) usa Base64 XML + `package_id`/`order_ids`; a fila T13 cuida do atraso pós-emissão.

## Segurança e falhas

- Fetch de imagens no servidor rejeita hosts privados/loopback (SSRF).
- Respostas `code=0` com `data.errors` / `extra_errors` / falhas por invoice são tratadas como **falha**.
- Cotação de taxas: `TIKTOK_COTACAO_INDISPONIVEL` → use a regra configurada (fallback honesto).
- Logs gravam resumos redigidos (sem tokens, XML completo ou documentos).

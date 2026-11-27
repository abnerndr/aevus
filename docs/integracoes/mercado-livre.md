# Mercado Livre

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes` (Minhas Lojas).

## Escopo desta versão

- OAuth 2.0 com `state` de uso único (usuário + sessão + canal + expiração).
- Tokens criptografados em `marketplace_credentials` (refresh rotacionado com trava no banco).
- Cotação de taxas via `/sites/MLB/listing_prices` (simulador usa a API quando a loja está conectada; se falhar, mantém a **regra configurada** com rótulo de fallback — nunca inventa cotação oficial).
- Publicação/atualização de anúncios a partir do catálogo local, respeitando tags do vendedor (`user_product_seller`, `warehouse_management` / multiwarehouse: **não** envia `available_quantity` nesses casos).
- Webhook `orders_v2` como **gatilho**: allowlist `/orders/{id}`, busca o pedido canônico com as credenciais da loja, confere vendedor/aplicativo e faz upsert idempotente.
- Envio de NF-e via `POST /shipments/{id}/invoice_data/?siteId=MLB` (XML `nfeProc` autorizado de produção). XML de homologação Focus/SEFAZ (`tpAmb=2`) **não** é aceito como nota de produção do ML.

## Testes locais × homologação ao vivo

| Ambiente | O que valida | Credenciais ML |
| --- | --- | --- |
| Local (CI/dev) | Contratos HTTP com transport mockado, OAuth state, refresh concorrente, webhook allowlist, upsert de pedidos | **Não** usa `ML_APP_ID` real; fixtures/mocks |
| Homologação ao vivo | Autorização real, primeiro anúncio e webhook em conta de teste ML | App real + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de `ML_APP_ID` / `ML_CLIENT_SECRET` e URL pública — não afirmar sucesso de homologação sem essas provas.

## Pré-requisitos

1. Conta vendedor ativa no Mercado Livre Brasil (MLB).
2. Aplicativo criado em [Mercado Livre Developers](https://partners.mercadolivre.com.br/).
3. Variáveis no servidor (nunca no navegador):
   - `ML_APP_ID`
   - `ML_CLIENT_SECRET`
   - `APP_URL` (origem pública sem path; o callback será `{APP_URL}/api/integracoes/mercado_livre/callback`)
4. Opcional: `ML_ALLOW_INVOICE_UPLOAD=true` apenas quando for enviar XML autorizado de produção.
5. Webhook de notificações apontando para `{APP_URL}/api/webhooks/mercado-livre` (tópico `orders_v2`).

## Permissões do aplicativo

- Leitura e escrita de anúncios e estoque.
- Leitura de pedidos e envios (incluindo `shipment` ids).
- Envio de XML de NF-e para shipments com `invoice_pending`.
- Consulta de preços/comissões (`listing_prices`).

## Passo a passo (primeiro anúncio)

1. **Crie o app** no portal de desenvolvedores e copie `APP_ID` / `CLIENT_SECRET` para o servidor.
2. **Configure o redirect URI** exatamente como `{APP_URL}/api/integracoes/mercado_livre/callback`.
3. **Configure o webhook** `{APP_URL}/api/webhooks/mercado-livre` para `orders_v2`.
4. Em **Minhas Lojas**, abra o card Mercado Livre → **Conectar Loja**.
5. Autorize no fluxo oficial do ML; o Aevus troca o `code`, criptografa tokens e marca a loja como **Conectada**.
6. Use **Testar Conexão** para validar o token.
7. Cadastre o produto no catálogo local (imagens em URL pública).
8. Em **Editar produto**, use **Publicar no Mercado Livre**: informe categoria MLB, tipo (Clássico/Premium) e, se a conta for warehouse, o `store_id` do depósito.
9. Confira o log em Minhas Lojas e o `external_item_id` no vínculo.

## Segurança

- Não existe cabeçalho secreto inventado no webhook: a validação é allowlist de `resource` + fetch autenticado + checagem de `user_id` / `application_id`.
- Logs gravam apenas resumos redigidos (sem tokens, Authorization, XML completo ou documentos).
- Falhas de importação **não** respondem como sucesso.

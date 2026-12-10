# Mercado Livre

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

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
| Homologação ao vivo | Autorização real, primeiro anúncio e webhook em conta de teste ML | App da plataforma + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de `ML_APP_ID` / `ML_CLIENT_SECRET` e URL pública — não afirmar sucesso de homologação sem essas provas.

## Operador da plataforma (uma vez)

1. Crie **um** aplicativo em [Mercado Livre Developers / Partners](https://partners.mercadolivre.com.br/).
2. Defina no servidor (Dokploy / `.env`), nunca no navegador:
   - `ML_APP_ID`
   - `ML_CLIENT_SECRET`
   - `APP_URL` (callback = `{APP_URL}/api/integracoes/mercado_livre/callback`)
3. Configure o webhook `{APP_URL}/api/webhooks/mercado-livre` para `orders_v2`.
4. Opcional: `ML_ALLOW_INVOICE_UPLOAD=true` apenas com XML autorizado de produção.

Documentação oficial: [autenticação e autorização](https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao), [notificações](https://developers.mercadolivre.com.br/pt_br/notificacoes).

## Vendedor (no painel)

### Pré-requisitos

1. Conta vendedor ativa no Mercado Livre Brasil (MLB).
2. Permissão para autorizar o aplicativo Aevus na conta.
3. App da plataforma já configurado pelo operador — **não** é necessário criar app nem colar secrets.

### Permissões solicitadas

- Leitura e escrita de anúncios e estoque.
- Leitura de pedidos e envios (incluindo `shipment` ids).
- Envio de XML de NF-e para shipments com `invoice_pending`.
- Consulta de preços/comissões (`listing_prices`).

### Passo a passo

1. Em **Integrações**, abra o card Mercado Livre → **Guia passo a passo** (links oficiais).
2. Clique em **Conectar Loja** e autorize no fluxo oficial do ML.
3. O Aevus troca o `code`, criptografa tokens e marca a loja como **Conectada**.
4. Use **Testar Conexão**.
5. Cadastre o produto no catálogo e, em **Editar produto**, **Publicar no Mercado Livre** (categoria MLB, Clássico/Premium; se warehouse, informe o `store_id` do depósito).
6. Confira o log em Integrações e o `external_item_id` no vínculo.

## Segurança

- Não existe cabeçalho secreto inventado no webhook: a validação é allowlist de `resource` + fetch autenticado + checagem de `user_id` / `application_id`.
- Logs gravam apenas resumos redigidos (sem tokens, Authorization, XML completo ou documentos).
- Falhas de importação **não** respondem como sucesso.

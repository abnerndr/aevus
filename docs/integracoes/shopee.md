# Shopee

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

## Escopo desta versão

- OAuth v2 Brasil (`auth_type=seller`) com `state` ecoado (uso único: usuário + sessão + canal + expiração).
- Assinatura HMAC-SHA256 em cada chamada: **pública** (`partner_id + path + timestamp`) para token/refresh; **shop** (`+ access_token + shop_id`) para APIs da loja.
- Tokens no topo da resposta com `expire_in` (segundos); refresh rotacionado e persistido atomicamente (`ensureFreshMarketplaceCredentials` com trava de linha).
- Publicação via `v2.product.add_item` com `image.image_id_list` (IDs de upload — nunca URL crua), `seller_stock` (+ `location_id` quando aplicável), peso em **KG**, dimensões em **CM**, `condition=NEW` (BR) e `logistic_info` habilitada.
- Sincronização de preço/estoque; importação paginada de pedidos preservando descontos, frete do comprador e `invoice_data` (campos mascarados permanecem desconhecidos).
- Upload de NF-e: multipart XML + `order_sn` + `file_type=4`. O atraso de ~5 minutos pós-emissão (SERPRO) é tratado pelo worker de entrega — este adapter **não** dorme na requisição.

## Testes locais × homologação ao vivo

| Ambiente | O que valida | Credenciais Shopee |
| --- | --- | --- |
| Local (CI/dev) | Assinatura HMAC com vetores fixos, contratos HTTP mockados, OAuth state, upsert de pedidos, SSRF em fetch de mídia | **Não** usa `SHOPEE_PARTNER_ID` real; fixtures/mocks |
| Homologação ao vivo | Autorização real sandbox/produção, primeiro item e importação | Partner app da plataforma + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de `SHOPEE_PARTNER_ID` / `SHOPEE_PARTNER_KEY` e URL pública — **não** afirmar sucesso de sandbox/produção sem essas provas.

## Operador da plataforma (uma vez)

1. Crie **um** aplicativo em [Shopee Open Platform](https://open.shopee.com/).
2. Defina no servidor:
   - `SHOPEE_PARTNER_ID`
   - `SHOPEE_PARTNER_KEY`
   - `APP_URL` (callback = `{APP_URL}/api/integracoes/shopee/callback`)
   - Opcional: `SHOPEE_SANDBOX=true`
   - Opcional: `SHOPEE_ALLOW_INVOICE_UPLOAD=true` com XML de produção
3. Autorize o domínio de callback no console do partner app.

Guia oficial de autorização: [developer-guide/20](https://open.shopee.com/developer-guide/20).

## Sandbox vs Produção

| | Sandbox | Produção |
| --- | --- | --- |
| Auth | `https://open.sandbox.test-stable.shopee.com.br/auth` | `https://open.shopee.com.br/auth` |
| API (padrão) | `https://openplatform.sandbox.test-stable.shopee.sg` | `https://partner.shopeemobile.com` (ou `openplatform.shopee.com.br`) |
| Flag | `SHOPEE_SANDBOX=true` | omitir / `false` |

## Vendedor (no painel)

### Pré-requisitos

1. Conta vendedor Shopee Brasil com **CNPJ** e **Inscrição Estadual** ativos.
2. Permissão para autorizar o app Aevus na loja.
3. Partner app da plataforma já configurado — **não** cole `partner_id`/`partner_key` por loja.

### Permissões solicitadas

- Autorização de vendedor (`auth_type=seller`).
- Produto e estoque (incluindo `seller_stock` e `location_id`).
- Pedidos (`order_sn`, descontos, frete do comprador e `invoice_data`).
- Upload de NF-e multipart (`file_type=4`) após propagação SERPRO.

### Passo a passo

1. Em **Integrações**, abra o card Shopee → **Guia passo a passo**.
2. Clique em **Conectar Loja** e autorize no fluxo oficial.
3. O callback ecoa `state` e envia `code` + `shop_id`; o Aevus criptografa tokens e marca **Conectada**.
4. Use **Testar Conexão**.
5. Em **Editar produto**, **Publicar na Shopee** (`category_id`, atributos, `location_id` se necessário).
6. Use **Importar pedidos** no card da loja quando precisar sincronizar.

## Segurança

- Fetch de imagens no servidor rejeita hosts privados/loopback/link-local, redirects inseguros e impõe limite de tamanho/tipo/prazo (SSRF).
- Logs gravam resumos redigidos (sem tokens, XML completo ou documentos).
- Erros do provedor com `error` não vazio ou `warning` de falha parcial **não** são tratados como sucesso, mesmo em HTTP 200.
- Cotação de taxas: `SHOPEE_COTACAO_INDISPONIVEL` → use a regra configurada (fallback honesto).

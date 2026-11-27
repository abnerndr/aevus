# Shopee

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes` (Minhas Lojas).

## Escopo desta versão

- OAuth v2 Brasil (`auth_type=seller`) com `state` ecoado (uso único: usuário + sessão + canal + expiração).
- Assinatura HMAC-SHA256 em cada chamada: **pública** (`partner_id + path + timestamp`) para token/refresh; **shop** (`+ access_token + shop_id`) para APIs da loja.
- Tokens no topo da resposta com `expire_in` (segundos); refresh rotacionado e persistido atomicamente (`ensureFreshMarketplaceCredentials` com trava de linha).
- Publicação via `v2.product.add_item` com `image.image_id_list` (IDs de upload — nunca URL crua), `seller_stock` (+ `location_id` quando aplicável), peso em **KG**, dimensões em **CM**, `condition=NEW` (BR) e `logistic_info` habilitada.
- Sincronização de preço/estoque; importação paginada de pedidos preservando descontos, frete do comprador e `invoice_data` (campos mascarados permanecem desconhecidos).
- Upload de NF-e: multipart XML + `order_sn` + `file_type=4`. O atraso de ~5 minutos pós-emissão (SERPRO) é da **T13** — este adapter **não** dorme na requisição.

## Testes locais × homologação ao vivo

| Ambiente | O que valida | Credenciais Shopee |
| --- | --- | --- |
| Local (CI/dev) | Assinatura HMAC com vetores fixos, contratos HTTP mockados, OAuth state, upsert de pedidos, SSRF em fetch de mídia | **Não** usa `SHOPEE_PARTNER_ID` real; fixtures/mocks |
| Homologação ao vivo | Autorização real sandbox/produção, primeiro item e importação | App real + callback público HTTPS |

Esta entrega cobre os testes locais. Homologação ao vivo depende de `SHOPEE_PARTNER_ID` / `SHOPEE_PARTNER_KEY` e URL pública — **não** afirmar sucesso de sandbox/produção sem essas provas.

## Pré-requisitos (Brasil)

1. Conta vendedor Shopee Brasil com **CNPJ** e **Inscrição Estadual** ativos.
2. Aplicativo criado em [Shopee Open Platform](https://open.shopee.com/).
3. Variáveis no servidor (nunca no navegador):
   - `SHOPEE_PARTNER_ID`
   - `SHOPEE_PARTNER_KEY`
   - `APP_URL` (origem pública; callback = `{APP_URL}/api/integracoes/shopee/callback`)
   - Opcional: `SHOPEE_SANDBOX=true` para sandbox
   - Opcional: `SHOPEE_ALLOW_INVOICE_UPLOAD=true` apenas com XML autorizado de produção
4. Domínio de callback autorizado no console do app.

## Sandbox vs Produção

| | Sandbox | Produção |
| --- | --- | --- |
| Auth | `https://open.sandbox.test-stable.shopee.com.br/auth` | `https://open.shopee.com.br/auth` |
| API (padrão) | `https://openplatform.sandbox.test-stable.shopee.sg` | `https://partner.shopeemobile.com` (ou `openplatform.shopee.com.br`) |
| Flag | `SHOPEE_SANDBOX=true` | omitir / `false` |

## Passo a passo

1. **CNPJ/IE** — confirme a conta vendedor BR.
2. **Crie o app** no Open Platform e copie `partner_id` / `partner_key` para o servidor.
3. **Configure o redirect** exatamente como `{APP_URL}/api/integracoes/shopee/callback`.
4. Em **Minhas Lojas**, abra o card Shopee → **Conectar Loja**.
5. Autorize no fluxo oficial; o callback ecoa `state` e envia `code` + `shop_id`.
6. O Aevus troca o código com assinatura pública, criptografa tokens e marca a loja **Conectada**.
7. Use **Testar Conexão**.
8. Em **Editar produto**, **Publicar na Shopee**: informe `category_id`, atributos obrigatórios e, se necessário, `location_id`.
9. Use **Importar pedidos** no card da loja (paginação por cursor).
10. Envio de NF-e (quando habilitado) usa multipart; aguarde a fila T13 para o intervalo SERPRO.

## Segurança

- Fetch de imagens no servidor rejeita hosts privados/loopback/link-local, redirects inseguros e impõe limite de tamanho/tipo/prazo (SSRF).
- Logs gravam resumos redigidos (sem tokens, XML completo ou documentos).
- Erros do provedor com `error` não vazio ou `warning` de falha parcial **não** são tratados como sucesso, mesmo em HTTP 200.
- Falhas de importação **não** respondem como sucesso.

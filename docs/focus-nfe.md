# Focus NFe — emissão, webhook e envio ao marketplace

## Tokens (nunca misturar)

| Variável | Uso |
| --- | --- |
| `FOCUS_NFE_MASTER_TOKEN` | Token **administrativo** da conta Focus. Só para `POST/PUT /v2/empresas` (cadastro/atualização do emissor + certificado). |
| `FOCUS_NFE_TOKEN` | Alias legado do master. Preferir `FOCUS_NFE_MASTER_TOKEN`. |
| Token de emissão por CNPJ | Retornado pela Focus como `token_homologacao` / `token_producao` ao criar a empresa. Fica criptografado em `focus_issuers` **por vendedor**. Usado em `POST/GET/DELETE /nfe`. |

**Nunca** use o token de emissão de um CNPJ para emitir no de outro. **Nunca** use o master token para emitir NF-e.

## Ambiente

- `FOCUS_NFE_ENVIRONMENT=homologacao` (padrão) → base `https://homologacao.focusnfe.com.br/v2`
- `FOCUS_NFE_ENVIRONMENT=producao` → base `https://api.focusnfe.com.br/v2`
- Cadastro de empresas (`/empresas`) usa sempre a API de produção da Focus, com o master token.

XML de homologação (`tpAmb=2`) **não** é enviado aos marketplaces como nota válida. O status de entrega fica `blocked_homolog` até haver produção configurada.

## Certificado e emissor

1. Cadastre o perfil fiscal + A1 em **Configurações** (T12).
2. Na primeira emissão, o app chama a Focus com `certificado_especifico=true` e grava o token de emissão do ambiente atual em `focus_issuers`.
3. Fluxo alternativo: vincular emissor já existente via `ensureFocusIssuer({ existing: { focusCompanyId, emissionToken, cnpj } })` (uso interno/admin).

## Webhook

- Rota: `POST /api/webhooks/focus-nfe`
- Autenticação: `Authorization: Bearer ${FOCUS_NFE_WEBHOOK_SECRET}` (ou o próprio segredo cru, conforme header configurado na Focus)
- O body **não** é a fonte da verdade: após autenticar, o app consulta `GET /nfe/{ref}` com o token do emissor dono da nota e só então atualiza status.

## Downloads XML/DANFE

- `GET /api/nfe/:invoiceId/xml` e `/danfe` (sessão do dono)
- Origem restrita aos hosts Focus; redirects para origem não confiável não reenviam credenciais; tamanho limitado.

## Envio ao marketplace

Após autorização:

| Canal | Comportamento |
| --- | --- |
| Mercado Livre / TikTok | `delivery_status=pending` imediato |
| Shopee | `scheduled` com `delivery_due_at` = agora + 5 minutos (SERPRO) |

O worker DB-backed (`src/workers/invoice-delivery.ts` / `POST /api/internal/invoice-delivery`) processa jobs vencidos e sobrevive a restart. Reenvio manual: botão **Reenviar ao marketplace** no detalhe do pedido.

Flags por canal (`ML_ALLOW_INVOICE_UPLOAD`, `SHOPEE_ALLOW_INVOICE_UPLOAD`, `TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD`) continuam obrigatórias e só aceitam XML de produção.

## APIs do painel

| Rota | Função |
| --- | --- |
| `POST /api/pedidos/:id/emitir-nfe` | Emite (claim de `provider_ref` antes da Focus) |
| `POST /api/pedidos/emitir-nfe-lote` | Lote; falhas por pedido são preservadas |
| `POST /api/pedidos/:id/nfe/cancelar` | Cancela conforme elegibilidade da Focus/SEFAZ (`justificativa`) |
| `POST /api/pedidos/:id/nfe/reenviar-marketplace` | Retry manual de entrega |
| `GET /api/nfe/:invoiceId/xml` · `/danfe` | Download com ownership da sessão |
| `POST /api/webhooks/focus-nfe` | Webhook autenticado + consulta canônica |
| `POST /api/internal/invoice-delivery` | Tick do worker (Bearer `INVOICE_DELIVERY_WORKER_SECRET`) |

### Worker: startup e retry

1. Compose sobe `invoice-delivery-worker` após o `app` saudável.
2. Sem `INVOICE_DELIVERY_WORKER_SECRET`, o processo do worker encerra com erro; a rota interna responde `503 WORKER_NAO_CONFIGURADO`.
3. Cada tick falho (rede/HTTP) é logado; o loop dorme `INVOICE_DELIVERY_POLL_MS` e tenta de novo. Jobs vencidos permanecem no PostgreSQL (`delivery_status` / `delivery_due_at`), inclusive o atraso de 5 minutos da Shopee.
4. Homologação Focus não envia XML a marketplaces de produção (`blocked_homolog`).

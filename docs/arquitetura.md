# Arquitetura da plataforma

Monólito Next.js (App Router) + PostgreSQL 16. Sem microserviços: um app, um banco, um worker opcional de envio de NF-e.

## Camadas

| Pasta | Papel |
| --- | --- |
| `src/app/(painel)` / `(conta)` | Páginas do painel e autenticação. O grupo `(painel)` não altera URLs. |
| `src/app/api` | Rotas HTTP. Respostas via `apiSuccess` / `apiError`. |
| `src/components` | UI do painel, formulários e shadcn/ui. |
| `src/schemas` | Zod compartilhado entre React Hook Form e API. |
| `src/services` | Regras de negócio testáveis (preço, estoque, pedidos, NF-e, dashboard). |
| `src/integrations` | `MarketplaceAdapter` + adapters ML/Shopee/TikTok + cliente Focus NFe. |
| `src/db` | Drizzle schema, cliente `pg`, migrate e seed. |
| `src/lib` | Auth/sessão, criptografia AES-GCM, redaction de logs, utilitários. |
| `src/workers` | Poller DB-backed de entrega de NF-e aos marketplaces. |
| `docs/` | Guias práticos (este arquivo, integrações, fiscal, deploy). |

Não há pasta `src/fiscal` separada: emissão e webhook ficam em `src/integrations/focus-nfe` e `src/services/invoices`.

## Rotas do painel

| Página | URL | Estado |
| --- | --- | --- |
| Dashboard | `/` | Resumo 7/30/90 dias ([dashboard.md](./dashboard.md)) |
| Produtos | `/produtos`, `/produtos/novo`, `/produtos/:id/editar` | CRUD + simulador ([produtos.md](./produtos.md)) |
| Pedidos | `/pedidos` | Lista, confirmação de venda, NF-e ([pedidos.md](./pedidos.md)) |
| Notas Fiscais | `/notas-fiscais` | Placeholder de navegação; emissão/consulta no detalhe de pedidos |
| Integrações | `/integracoes` | Minhas Lojas + guias in-app ([integracoes.md](./integracoes.md)) |
| Configurações | `/configuracoes` | Preferências + perfil fiscal A1 |
| Conta | `/login`, `/cadastro` | Sessão cookie HttpOnly |

## APIs: público × privado × interno

| Classe | Exemplos | Autenticação |
| --- | --- | --- |
| Público | `GET /api/health`, callbacks OAuth, webhooks Focus/ML | Health sem cookie; webhooks/OAuth com protocolo do provedor |
| Privado (cookie) | `/api/produtos`, `/api/pedidos`, `/api/configuracoes`, `/api/dashboard`, `/api/integracoes` (exceto callbacks) | Sessão + `Origin` = `APP_URL` em mutações; mutações de edição exigem `x-aevus-session-id` |
| Interno | `POST /api/internal/invoice-delivery` | `Authorization: Bearer ${INVOICE_DELIVERY_WORKER_SECRET}` |

`ownerId` vem sempre da sessão (ou do binding OAuth/webhook). Payloads de cliente nunca definem o dono. Leituras e escritas filtram por `user.id`.

## Dados e dinheiro

- Monetário em **centavos** inteiros de BRL; comissões/margens em **pontos-base** (0–10000).
- Credenciais OAuth, certificado A1 e tokens Focus usam AES-256-GCM (`CREDENTIAL_ENCRYPTION_KEY`).
- `sync_logs` guardam só resumos redigidos (sem Bearer, XML completo, CPF/CNPJ completo).
- Seed de taxas: quatro exemplos com `ownerId = null` e `exampleLabel` — valores ilustrativos, não tarifas vigentes.

## Compose e worker

- Local: `docker-compose.yml` (app + postgres + migrate + `invoice-delivery-worker`).
- Produção/Dokploy: `docker-compose.dokploy.yml` (mesmo conjunto; postgres sem porta no host).
- Worker: poll `INVOICE_DELIVERY_POLL_MS` (padrão 30s) → `POST /api/internal/invoice-delivery`. Jobs em `invoices.delivery_status` / `delivery_due_at` (atraso Shopee 5 min). Sem segredo → HTTP 503. Falha de tick é logada e o loop continua (retry no próximo intervalo).

## Homologação externa

Contratos HTTP e fixtures locais cobrem ML, Shopee, TikTok e Focus. Homologação ao vivo com credenciais reais **não** foi executada nesta entrega e não é bloqueio de código. Ver guias em `docs/integracoes/` e [focus-nfe.md](./focus-nfe.md).

## Dependência de desenvolvimento (esbuild)

`npm audit` pode reportar advisory moderado do servidor de desenvolvimento do **esbuild 0.18.x** na cadeia do `drizzle-kit` (`@esbuild-kit/*`). Os comandos entregues (`db:migrate`, `db:seed`, `test`, `build`) usam `tsx`/Next, não esse servidor. `npm audit --omit=dev` retorna 0. Não fazer downgrade cego do Drizzle Kit. [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)

## Documentação relacionada

- [README](../README.md) — subida local em menos de 5 minutos
- [Banco de dados](./banco-de-dados.md) — schema, migrate, seed, crypto
- [Deploy Dokploy](./deploy-dokploy.md) — produção, domínio, worker
- [Conta e preferências](./conta-e-preferencias.md) — sessão e ownership de API

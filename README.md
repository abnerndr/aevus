# Aevus

Plataforma multicanal para gerenciar produtos, pedidos, notas fiscais e integrações de venda.

## Desenvolvimento local

Meta: com Docker Desktop já instalado e imagens em cache, qualquer desenvolvedor sobe o painel em **menos de cinco minutos** seguindo os passos abaixo (inclui `cp` do `.env` e o primeiro `Criar conta`). O primeiro download de `postgres:16-alpine` / build Node depende da rede e fica fora desse orçamento.

### Aplicação e PostgreSQL no Docker

Execute os comandos na raiz do repositório.

```bash
cp .env.example .env
# Gere uma chave local se for testar criptografia/credenciais:
# openssl rand -base64 32  →  CREDENTIAL_ENCRYPTION_KEY=
docker compose up --build --wait
```

Abra http://localhost:3000/login. O seed cria o administrador `admin@aevus.local` com a senha `altere-esta-senha`, a menos que `ADMIN_EMAIL` e `ADMIN_PASSWORD` digam outra coisa. O app inicia em modo de desenvolvimento depois que o PostgreSQL 16 fica saudável e as migrations terminam. Após editar o código, reconstrua a imagem com o mesmo comando ou execute o Next.js no host para acompanhar as mudanças.

`docker compose ps -a` mostra `app` e `postgres` saudáveis, `migrate` encerrado com código zero e `invoice-delivery-worker` em execução (quando `INVOICE_DELIVERY_WORKER_SECRET` estiver definido; sem o segredo o worker falha ao autenticar e a rota interna responde 503). A rota `/api/health` também verifica a conexão com o banco. O migrate aplica o Prisma e o seed: cria o administrador de `ADMIN_EMAIL` e os exemplos de taxas. Entre com esse e-mail em http://localhost:3000/login. `docker compose down` encerra a pilha e mantém o volume do banco.

As portas do host ficam em loopback. Em caso de conflito (outra instância na 5432/3000), ajuste `APP_PORT` ou `POSTGRES_PORT` em `.env`. Ajuste também `APP_URL` para a origem usada e a porta em `DATABASE_URL` se o Next.js rodar no host.

### Next.js no host

O projeto aceita as séries Node.js 22, a partir de 22.13, e 24. A validação foi feita com Node.js 24 LTS.

```bash
cp .env.example .env
docker compose up -d --wait postgres
npm ci
npm run db:migrate
npm run dev
```

O `DATABASE_URL` de `.env` aponta para a porta local do PostgreSQL. Se alterar a senha local do Compose, ajuste também essa URL. Gere `CREDENTIAL_ENCRYPTION_KEY` com `openssl rand -base64 32` ao configurar credenciais.

Consulte o [guia do banco de dados](docs/banco-de-dados.md) para migrations e seed. Use o [guia de deploy no Dokploy](docs/deploy-dokploy.md) para configurar o ambiente de produção.

## Estrutura

| Pasta | Conteúdo |
| --- | --- |
| `src/app/` | Rotas do App Router, layout raiz e tema global. |
| `src/app/(painel)/` | Layout e páginas do painel. A pasta agrupa as rotas sem alterar as URLs. |
| `src/components/panel/` | Navegação e componentes compartilhados entre as páginas do painel. |
| `src/components/ui/` | Componentes shadcn/ui com primitivas Radix, incluindo Form e Sonner. |
| `src/components/providers.tsx` | Provedor do TanStack Query e ponto de montagem das notificações. |
| `src/schemas/` | Schemas Zod compartilhados entre formulários e API. |
| `src/services/` | Regras de negócio (preço, estoque, pedidos, NF-e, dashboard). |
| `src/lib/` | Auth, criptografia, redaction de logs e utilitários. |
| `src/integrations/` | `MarketplaceAdapter`, adapters ML/Shopee/TikTok e Focus NFe. |
| `src/workers/` | Worker de entrega de NF-e aos marketplaces. |
| `src/db/` | Cliente Prisma, seed e comando de migrate. |
| `prisma/` | Schema Prisma e migrations SQL. |
| `docs/` | Guias de desenvolvimento e especificação do produto. |

Detalhes: [docs/arquitetura.md](docs/arquitetura.md).

## Verificação

```bash
npm test
npm run lint -- --ignore-pattern '.superpowers/**'
npm run typecheck
npm run build
```

Com `TEST_DATABASE_URL` apontando para um PostgreSQL já migrado, a suíte inclui testes de integração (auth, ownership, crypto, pricing, rotas principais). Sem a variável, só os unitários rodam.

O [guia da base do painel](docs/base-do-painel.md) descreve as rotas e o contrato das respostas JSON. O [guia de conta e preferências](docs/conta-e-preferencias.md) explica o cadastro, a configuração de sessão e os percentuais da loja. O [guia de precificação](docs/precificacao.md) explica a simulação, as regras por canal e o contrato de cotações. O [guia de produtos](docs/produtos.md) cobre o CRUD do catálogo, o simulador em tempo real e o editor de regras de taxa. O [guia de integrações](docs/integracoes.md) cobre a área Integrações (onboarding multi-tenant), o contrato `MarketplaceAdapter`, credenciais por loja no banco, logs e os guias por canal. ENVs são só da plataforma — ver [`.env.example`](.env.example) e [deploy Dokploy](docs/deploy-dokploy.md). O [guia de pedidos](docs/pedidos.md) cobre o painel unificado, a confirmação de venda, a baixa idempotente de estoque e a sincronização entre canais. O [guia fiscal MEI/Simples](docs/fiscal-mei-simples.md) cobre o perfil fiscal e o certificado A1. O [guia Focus NFe](docs/focus-nfe.md) cobre emissão, webhook, downloads, worker e envio ao marketplace. O [guia do dashboard](docs/dashboard.md) cobre faturamento, taxas, lucro estimado, NF-e pendentes e estoque baixo. O [guia de arquitetura](docs/arquitetura.md) resume camadas, ownership e Compose.

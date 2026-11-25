# Aevus

Plataforma multicanal para gerenciar produtos, pedidos, notas fiscais e integrações de venda.

## Desenvolvimento local

Use o Node.js 22.13 ou superior e o npm.

```bash
npm ci
npm run dev
```

Abra http://localhost:3000. O painel inicial funciona sem variáveis de ambiente.

O [guia do banco de dados](docs/banco-de-dados.md) descreve a configuração do PostgreSQL, as migrations e o seed.

## Estrutura

| Pasta | Conteúdo |
| --- | --- |
| `src/app/` | Rotas do App Router, layout raiz e tema global. |
| `src/app/(painel)/` | Layout e páginas do painel. A pasta agrupa as rotas sem alterar as URLs. |
| `src/components/panel/` | Navegação e componentes compartilhados entre as páginas do painel. |
| `src/components/ui/` | Componentes shadcn/ui com primitivas Radix, incluindo Form e Sonner. |
| `src/components/providers.tsx` | Provedor do TanStack Query e ponto de montagem das notificações. |
| `src/lib/` | Utilitários compartilhados e testes dos respectivos contratos. |
| `src/db/` | Conexão PostgreSQL, schema Drizzle e comandos de banco. |
| `drizzle/` | Migrations SQL versionadas, snapshots e histórico do Drizzle Kit. |
| `docs/` | Guias de desenvolvimento e especificação do produto. |

## Verificação

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

O [guia da base do painel](docs/base-do-painel.md) descreve as rotas e o contrato das respostas JSON.

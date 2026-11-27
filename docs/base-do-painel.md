# Base do painel

1. Instale as dependências com `npm ci`.
2. Execute `npm run dev` e acesse http://localhost:3000.
3. Use a navegação lateral no desktop ou o botão de menu em telas pequenas.

| Página | URL |
| --- | --- |
| Dashboard | `/` |
| Produtos | `/produtos`, `/produtos/novo`, `/produtos/:id/editar` |
| Pedidos | `/pedidos` |
| Notas Fiscais | `/notas-fiscais` (placeholder; emissão no detalhe de pedidos) |
| Integrações | `/integracoes` |
| Configurações | `/configuracoes` |
| Login / Cadastro | `/login`, `/cadastro` |

Visão modular: [arquitetura.md](./arquitetura.md).

## Componentes e formulários

A pasta `src/components/ui/` contém Button, Input, Form, Card, Table, Dialog, Tabs, Badge, Skeleton e Sonner. Os componentes de base vêm do registro Radix Nova. O Form vem do registro oficial New York v4 e integra React Hook Form. O resumo da home está em [dashboard.md](./dashboard.md).

Para implementar um formulário validado em tempo real, defina o schema Zod em um módulo compartilhado, use `zodResolver(schema)` com `useForm({ mode: "onChange" })` no cliente e reaproveite o mesmo schema na rota da API. Escreva as mensagens de validação em português. Use `toast` do pacote `sonner` para as notificações.

## Respostas JSON da API

Importe `apiSuccess` e `apiError` de `@/lib/api-response` nas rotas do App Router.

```ts
return apiSuccess({ id: produto.id }, { status: 201 });
```

O status padrão é 200 e o corpo segue o formato `{ success: true, data: … }`.

```ts
return apiError(
  {
    code: "VALIDACAO",
    message: "Confira os campos informados.",
    details: { nome: ["Informe o nome do produto."] },
  },
  { status: 422 },
);
```

Informe o status HTTP em cada erro. O corpo segue o formato `{ success: false, error: { code, message, details? } }`. Use `details` quando houver informações públicas adicionais para o cliente.

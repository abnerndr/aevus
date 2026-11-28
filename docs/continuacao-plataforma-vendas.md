# Prompt de continuação — Aevus / Plataforma de Vendas

Estado conferido em **27/11/2026**, fuso America/Sao_Paulo. Este documento foi solicitado pelo usuário para transferir o trabalho para outro chat.

## Solicitação para o novo chat

Continue a implementação do plano da plataforma de vendas **a partir do estado existente**, usando as skills `superpowers:subagent-driven-development` e `superpowers:executing-plans`. Não reinicie o projeto e não refaça tarefas concluídas. O modo de execução já escolhido foi **subagent-driven-development**, com implementador por tarefa, revisão independente e execução sequencial.

O usuário já definiu: **“Ainda não; validar localmente por enquanto”** sobre credenciais dos marketplaces e da Focus NFe. Portanto, implemente integrações reais configuráveis e valide os contratos localmente. Não espere credenciais nem alegue homologação externa realizada. Não faça push, merge, publicação ou deploy remoto sem autorização específica.

Retome primeiro o fechamento e a revisão da **T05, que já está implementada e commitada**. Depois execute T06–T15, sem perguntar a cada etapa se deve continuar. Preserve alterações posteriores eventualmente feitas pelo usuário.

## Localização e fontes de verdade

- Workspace Windows/WSL: `\\wsl.localhost\Ubuntu-24.04\home\abner\www\abnerndr\aevus`
- Caminho Linux: `/home/abner/www/abnerndr/aevus`
- Branch existente: `feat/plataforma-vendas`. Reutilize-a; o repositório foi criado para este projeto. Não havia código anterior ou branch main a preservar.
- **HEAD confirmado: `3786471`**, `feat: adicionar precificação e regras de taxa por vendedor`.
- Antes de criar este documento, `git status --short --branch` estava limpo.
- Este próprio documento é uma entrega de passagem de contexto; não foi commitado por este chat.
- Especificação original preservada: `docs/planos/especificacao-plataforma-vendas.md`.
- Plano executável: `docs/planos/plano_acao_plataforma_vendas.md`. Apenas os cabeçalhos das tarefas foram normalizados para os scripts das skills.
- Arquivo originalmente fornecido: `C:\Users\abner\Downloads\plano_acao_plataforma_vendas.md`.
- Diretório de memória do plano: `.superpowers/sdd/plano_acao_plataforma_vendas/` — abaixo chamado **W**.

Leia primeiro:

1. Este documento e o estado atual do Git.
2. `W/progress.md`: ledger com conclusões, decisões e achados menores.
3. `W/execution-guide.md` e `W/global-constraints.md`.
4. `W/task-5-brief.md`, `W/task-5-context.md` e `docs/precificacao.md`.
5. Os relatórios anteriores somente quando precisar de seus contratos.

**Atenção ao ledger:** suas últimas linhas ainda registram T05 em implementação. O Git foi conferido depois da interrupção e comprova o commit `3786471`. Atualize essa diferença; não refaça o código. `W/controller-handoff.md` também é anterior a esta conferência.

Há briefs de **todas as tarefas 1–15** e contextos complementares de **2–15** em W. Alguns briefs contêm trechos vinculantes da especificação; não os regenere apagando os complementos. `W/research.md` contém fontes oficiais e detalhes de APIs verificados em novembro de 2026.

## Quadro de execução — não repetir o que já foi aprovado

| Tarefa | Estado real | Commits / próxima ação |
| --- | --- | --- |
| T01 — Bootstrap e painel | **Concluída e revisada** | `cd0fe5c` + correção `d3c0e70` |
| T02 — Banco, migrations e criptografia | **Concluída e revisada** | `8d5779b` |
| T03 — Docker local e Dokploy | **Concluída e revisada** | `df541c4` + correção `c39e074` |
| T04 — Autenticação e preferências | **Concluída e revisada** | `d2e81c1` + correção `8640321` |
| T05 — Precificação e API de taxas | **Implementada e commitada; falta fechar evidência e revisar** | BASE `8640321`, HEAD `3786471` |
| T06 — Produtos, simulador e editor de taxas | Não iniciada | Consumir contratos de T04/T05 |
| T07 — MarketplaceAdapter e Minhas Lojas | Não iniciada | Contrato comum e guias |
| T08 — Mercado Livre | Não iniciada | OAuth, publicação, estoque, pedidos, nota |
| T09 — Shopee | Não iniciada | Reutilizar contratos e ingestão de T08 |
| T10 — TikTok Shop | Não iniciada | Reutilizar os mesmos contratos |
| T11 — Pedidos e baixa de estoque | Não iniciada | Idempotência e sincronização entre canais |
| T12 — Perfil fiscal e certificado A1 | Não iniciada | MEI/Simples, validação e criptografia |
| T13 — Focus NF-e e envio aos canais | Não iniciada | Emissão, consulta, callback, cancelamento e retry |
| T14 — Dashboard real | Não iniciada | Períodos 7/30/90 dias e dados persistidos |
| T15 — QA, documentação e Compose | Não iniciada | Depois, revisão global da branch |

Existem páginas de placeholder para algumas funcionalidades futuras. **Placeholder não significa tarefa implementada.**

## Ponto exato onde a execução parou: T05

A interrupção foi por **limite de uso**, não por um bloqueio técnico do projeto. O implementador era `/root/t05_pricing`; não presuma que esse agente estará acessível no novo chat.

Última informação recebida do implementador:

> Suíte PostgreSQL completa 92/92 (31 pricing, 7 CRUD), lint/types/build e bundle browser green. O patch já está staged com diff --check limpo. Estou finalizando uma verificação HTTP do build, commit local e relatório em seguida; sem impedimentos.

A conferência posterior encontrou:

- Commit `3786471` já realizado e checkout limpo antes deste Markdown.
- **`W/task-5-report.md` ainda não existe.**
- Scripts `W/t05-http-smoke.sh` e `W/t05-http-smoke.mjs` existem.
- O resultado final desse smoke HTTP não foi recebido. **Não o marque como aprovado sem evidência.**
- Nenhuma revisão independente da T05 foi feita.

Próximos passos concretos:

1. Conferir `git status` e `git log`, preservando mudanças novas.
2. Recuperar o relatório da T05 a partir do commit, fontes e evidências disponíveis. Identificar claramente o que foi reportado pelo implementador e o que for verificado agora. Se necessário, executar apenas a verificação faltante ou afetada, sem repetir todo o trabalho concluído.
3. Gerar o pacote de revisão **`8640321..3786471`**, usando a BASE da tarefa, não uma base escolhida por conveniência.
4. Despachar revisor independente com brief, contexto, relatório e pacote; exigir parecer de conformidade e qualidade.
5. Corrigir achados bloqueantes conforme a skill e fazer revisão focal das correções.
6. Só então marcar T05 concluída no ledger e iniciar T06.

Arquivos já entregues pela T05:

- `src/services/pricing/index.ts` e `pricing.test.ts`.
- `src/services/fee-rules.ts`.
- `src/schemas/fee-rules.ts` e `pricing.ts`.
- `src/app/api/regras-de-taxas/route.ts`, `responses.ts`, `fee-rules.integration.test.ts` e `[id]/route.ts`.
- `docs/precificacao.md` e atualização do README.

## Contratos e campos já implementados

### Stack e layout — T01

Next App Router com TypeScript, Tailwind, shadcn/Radix, React Hook Form + Zod, TanStack Query, Sonner, Drizzle/PostgreSQL e Vitest. Consulte `package.json` e o lockfile; não reinstale ou atualize versões sem necessidade.

Rotas do painel: `/`, `/produtos`, `/pedidos`, `/notas-fiscais`, `/integracoes`, `/configuracoes`, agrupadas em `(painel)`. `/login` e `/cadastro` ficam em `(conta)`.

O layout, navegação responsiva, providers e componentes já existem. Foram corrigidos foco de teclado do dashboard, orientação de Tabs e generic de FormField para valores transformados. Reutilize-os.

API padronizada em `src/lib/api-response.ts`:

- Sucesso: `{ success: true, data }`.
- Erro: `{ success: false, error: { code, message, details? } }`.

### Banco e criptografia — T02/T04

Schema existente: `src/db/schema.ts`. Migrations `0000_initial` e `0001_general_preferences` já versionadas. **Não recrie o schema ou zere o banco.**

Entidades existentes:

| Entidade | Campos/contratos relevantes |
| --- | --- |
| `users` | id, name, email, passwordHash, createdAt; e-mail único sem diferenciar maiúsculas |
| `sessions` | id, ownerId, tokenHash, expiresAt, createdAt |
| `userPreferences` | ownerId, theme, minimumMarginBps, defaultTaxRateBps, updatedAt |
| `stores` | ownerId, channel, shopName, externalShopId, status |
| `marketplaceCredentials` | storeId, ownerId, accessTokenEnc, refreshTokenEnc, expiresAt, scopes |
| `products` | ownerId, sku, title, description, costPriceCents, basePriceCents, stock, ncm, origin, weightG, dimensions, images |
| `productListings` | productId, storeId, ownerId, externalItemId, listingType, categoryId, attributes, publicationMetadata, salePriceCents, estimatedFeeCents, netProfitCents, syncStatus |
| `feeRules` | ownerId, channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents, exampleLabel |
| `orders` | ownerId, storeId, externalOrderId, buyerData, totalAmountCents, marketplaceFeeCents, status, invoiceId, stockAppliedAt, timestamps |
| `orderItems` | orderId, ownerId, productId, externalLineId, externalItemId, externalVariationId, title, quantity, unitPriceCents, unitCostCents |
| `fiscalProfiles` | ownerId, cnpj, razaoSocial, ie, taxRegime, crt, defaultCfop, defaultCsosn, address, certificateA1Enc, certificatePasswordEnc |
| `invoices` | ownerId, orderId, providerRef, accessKey, number, series, status, xmlUrl, danfeUrl, errorMessage |
| `syncLogs` | ownerId, storeId, channel, action, status, payloadSummary, errorDetail |

Há FKs compostas para impedir relações entre proprietários distintos. O proprietário é `ownerId`. Valores monetários são centavos inteiros; percentuais são pontos-base: `10000 = 100%`. Peso em gramas e dimensões em centímetros.

Canais canônicos: `mercado_livre`, `shopee`, `tiktok_shop`. Regimes: `MEI`, `SIMPLES_NACIONAL`.

`getDb()` em `@/db/client` inicializa o banco de forma lazy. Criptografia em `@/lib/credential-crypto`: AES-256-GCM; `CREDENTIAL_ENCRYPTION_KEY` é Base64 padrão de 32 bytes; envelope versionado `v1`. `getCredentialCipher()` usa a configuração; `encrypt(string|Buffer)` e `decrypt()` retornando Buffer. Não criar outro mecanismo de armazenamento de segredos.

O seed insere quatro modelos de taxas **ilustrativos**, sem usuários reais, e pode ser repetido. Modelos têm ownerId nulo; regras próprias têm ownerId e não têm exampleLabel. Nomes locais de anúncio dos exemplos: ML `classic`/`premium`, outros `standard`. Adapters futuros precisam mapear esses nomes aos IDs dos provedores, como `gold_special`/`gold_pro`.

`orders` ainda não tem uma coluna própria de metadados do provedor. T07/T08 devem preservar shipment/package IDs e detalhes necessários ao fiscal por uma alteração focada, sem colocar esses dados indevidamente em buyerData.

### Infraestrutura — T03

Já existem Dockerfile multi-stage, `docker-compose.yml`, `docker-compose.dokploy.yml`, `.env.example` e `docs/deploy-dokploy.md`.

- PostgreSQL16, volumes e migrations antes do app.
- Local: portas em loopback.
- Produção: banco em rede interna, sem porta publicada; app também tem rede de saída. Integração com Domains do Dokploy documentada.
- Node24 verificado; engines `^22.13.0 || ^24.0.0`.
- Docker usa Next standalone, runner sem privilégios e target separado para migrations.
- `GET /api/health` é público e sem cache. Consulta com prazo de1s; aquisição/conexão do pool com prazo de3s. Retorna200 ou503 genérico.
- Ambos os Compose já foram efetivamente construídos e executados na T03. Houve testes de falha de migration, indisponibilidade e recuperação do banco.

Na conferência de **27/11**, o daemon Docker Desktop estava indisponível. Não foi iniciado neste chat de passagem. A situação dos recursos temporários de T05 não pôde ser confirmada; verifique-os antes de limpar algo. Não toque em recursos alheios.

### Autenticação e preferências — T04

Não reimplementar login, cadastro, logout, hash de senha, sessões, formulários ou configurações gerais.

- Scrypt assíncrono para senhas; sessão opaca de256bits, somente hash persistido.
- Cookie `aevus_session`: HttpOnly, SameSite=Lax, Path=/, Secure em produção; validade fixa de7dias.
- Origem das mutações validada contra `APP_URL`.
- Preferências existentes: margem mínima e imposto padrão, ambos em BPS, defaults0, preservando tema.
- Cache Query, formulários RHF/Zod e mensagens em português; Sonner já localizado.

**Contrato importante, corrigido e revisado:**

- `requirePanelSession()` em `@/lib/auth/session` retorna `{ id, user }`. `id` é o UUID público da sessão, não o token secreto.
- `SessionUser` contém somente `{ id, name, email }`. `getCurrentUser()` e `requirePanelUser()` também existem.
- `sessionIdentityHeader` em `@/lib/auth/session-identity` vale `x-aevus-session-id`.
- Vincule editores, chaves Query e cabeçalhos à sessão que abriu a página.
- `withSession(request, async (user, sessionId) => ..., { requireSessionIdentity: true })` exige essa precondição nos endpoints de edição. Ausente:428; divergente:409. **ownerId sempre vem de user.id da sessão do cookie.**
- Cadastro/login/logout no navegador usam `withSessionMutationLock()` até concluir a resposta, coordenando abas com Web Locks.
- `requestApi<T>()`, `ApiRequestError` e `apiRequestErrorMessage()` já existem em `@/lib/api-request`.
- `getGeneralPreferences(ownerId)` e `saveGeneralPreferences(ownerId, preferences)` já existem.

T04 terminou com **54/54 testes**, PostgreSQL real, lint/types/build e Chromium, incluindo duas abas compartilhando cookies. Corrigidos e aprovados: formulário antigo escrevendo na próxima conta, logout atrasado apagando cookie novo e `.pipe()` do schema canônico. Não reabrir essas correções sem evidência nova.

### Precificação — T05, existente mas ainda sem revisão

`findFeeRule`, `calculatePricing` e `suggestPrice` são exportados de `@/services/pricing`, para navegador e servidor. Schemas ficam em `@/schemas/fee-rules` e `@/schemas/pricing`.

- Regra: channel, listingType, categoryId, commissionBps, fixedFeeCents, shippingEstimateCents; leitura acrescenta id, source (`custom`/`example`) e exampleLabel.
- Prioridade: própria da categoria → própria geral → exemplo da categoria → exemplo geral.
- Comissão e imposto arredondados separadamente; marketplaceFeeCents inclui comissão e taxa fixa.
- proceedsCents desconta taxas, frete estimado e imposto; netProfitCents também desconta o custo.
- marginBps é para exibição; belowMinimumMargin usa a razão sem arredondar. Venda zero tem margem/alerta nulos.
- Cotação de API tem contexto e preço exatos; não somar taxa fixa outra vez quando já incluída no total. Cotação antiga não se aplica a preço/contexto alterados.
- Impostos são estimativas configuradas; não há cálculo legal do DAS.

API já existente:

- `GET/POST /api/regras-de-taxas` e filtro opcional `?channel=`.
- `GET/PUT/DELETE /api/regras-de-taxas/[id]`.
- POST/PUT usam `feeRuleInputSchema` estrito. Mutações exigem origem e identidade de sessão.
- Exemplos globais podem ser lidos; personalização cria regra própria; exemplos não podem ser alterados/excluídos pelo vendedor.

**Decisão já registrada:** a tela para editar essas taxas pertence à **T06**, junto do simulador. Não considerar T05 incompleta por não ter essa tela; a implementação da UI continua obrigatória em T06.

## Regras para o restante do trabalho

- Código simples, sem microserviços ou filas complexas no MVP.
- Formulários RHF + Zod, validação durante edição e mensagens em português; requisições do cliente via TanStack Query.
- Mesmos schemas canônicos para frontend/API; transformações do formulário devem terminar no schema de payload.
- Cada funcionalidade tem documentação em `/docs`; cada marketplace tem guia visual no painel.
- Reutilizar auth, ownership, criptografia, schemas e ingestão comum; não criar uma arquitetura duplicada para cada adapter.
- Executar uma tarefa por vez. Implementador não cria subagentes ou revisor; controlador despacha revisão separada.
- Não dar ao implementador todo o histórico: fornecer brief/contexto, contratos necessários, restrições e caminho de relatório.
- Registrar BASE antes de cada tarefa, commits, revisões e decisões no ledger. Ler a referência `fix-loop.md` antes de cada rodada.
- Modelos explícitos conforme a skill: `gpt-6.2-sol` para implementação comum; julgamento mais complexo e revisão final com `gpt-6.2-astra`. Agentes com contexto novo (`fork_turns: none`).
- Não repetir testes já evidenciados apenas para confirmar o mesmo código; verificar o que faltar ou o que mudar. Revisores não rodam a suíte novamente sem uma dúvida concreta.
- Não apagar W agora e não usar `git clean -fdx`: ele contém relatórios, evidências e contexto necessários. Só tratar a limpeza conforme a skill no encerramento real.

## Cuidados já pesquisados para T07–T13

Leia `W/research.md` e o contexto da tarefa, com links oficiais. Não substituir pelos exemplos antigos que lembrar de memória.

- **Mercado Livre:** refresh tokens rotativos; modelos legacy/User Products/multiwarehouse coexistem. Tags do vendedor determinam payload de publicação/estoque. Webhook é gatilho para buscar recurso canônico autenticado e validar vendedor/aplicação; não buscar URL arbitrária nem exigir header secreto inventado. `sale_fee_amount` já inclui a taxa fixa.
- **Shopee:** documentação pública renderizou em browser mesmo quando o web fetch respondeu403. Sandbox atual, autorização Brasil com state, tokens top-level com `expire_in`, bases de assinatura pública/loja distintas. Publicação usa IDs de imagens realmente enviadas e `seller_stock`. NF-e por multipart exige **esperar5min**, com envio pendente persistente e retomável.
- **TikTok Shop:** seller OAuth usa service_id e `grant_type=authorized_code`; preservar shop_cipher. Assinar corpo/query exatos. Resposta code0 pode conter erros por item. Upload de NF-e atual: `/fulfillment/202502/invoice/upload`, com package/order IDs e XML Base64.
- **Pedidos/estoque:** idempotência transacional, concorrência e falhas parciais; preservar custos e datas históricos, referências dos provedores e dados fiscais. Falha remota precisa de retry persistente; não marcar sincronização como concluída indevidamente.
- **Fiscal:** MEI CRT4 e Simples CRT1. CNPJ já pode conter letras; chaves de NF-e continuam com44 caracteres, também podendo conter letras no trecho do CNPJ. Há referências oficiais e algoritmo em research.md. Não aplicar regex somente numérica nem remover letras.
- **Focus:** Basic(token:); token administrativo e tokens de emissão por empresa/ambiente são distintos. Guardar A1 localmente não cadastra o emitente na Focus. Não usar token de uma empresa como autorização para qualquer CNPJ. Padrão homologação; não enviar XML de homologação a marketplace de produção como nota válida. Timeout ambíguo de emissão exige consultar/reutilizar a mesma referência, evitando duplicidade.

## Achados menores ainda registrados

Não são motivo para refazer T01–T04. Ler as linhas completas no ledger e levar à revisão final:

- Helper de teste PostgreSQL: garantir liberação do cliente mesmo se ROLLBACK falhar.
- CLI do banco emite mensagens de `.env` ausente mesmo com configuração fornecida pelo ambiente.
- ESLint9 está fixado por compatibilidade de peers; aviso de depreciação na instalação.
- Advisory de esbuild transitivo nas ferramentas de desenvolvimento do Drizzle Kit; não foi encontrado na dependência de produção. Não fazer downgrade automático sugerido por audit sem avaliar.
- Lint varre auxiliares ignorados de `.superpowers`; enquanto existirem, usar `npm run lint -- --ignore-pattern '.superpowers/**'`. Reavaliar comando normal na limpeza final.
- `parseJsonBody` entrega undefined ao schema em JSON malformado; schemas atuais rejeitam, mas um schema raiz opcional/default poderia aceitar. Corrigir quando pertinente ou na triagem final.

Sonner e engines, também mencionados em achados antigos, **já foram resolvidos**.

## Ambiente e comandos úteis

Shell da ferramenta: PowerShell. Use Git/Linux pelo WSL; Git nativo do Windows falhou no cwd UNC. Operações WSL/escritas podem exigir `sandbox_permissions=require_escalated`; siga o mecanismo normal, sem contornar rejeições.

Não havia `AGENTS.md` nos ancestrais durante a execução. Respeite algum arquivo novo que aparecer. Na conferência de passagem, `rg` não foi encontrado como executável direto no WSL; use uma alternativa disponível se continuar ausente.

Node usado no host: `/home/abner/.nvm/versions/node/v24.21.0/bin`. `W/run.sh` configura o PATH para não executar npm do Windows por acidente.

```powershell
wsl.exe -d Ubuntu-24.04 --cd /home/abner/www/abnerndr/aevus --exec git status --short --branch
wsl.exe -d Ubuntu-24.04 --cd /home/abner/www/abnerndr/aevus --exec bash .superpowers/sdd/plano_acao_plataforma_vendas/run.sh npm test
wsl.exe -d Ubuntu-24.04 --cd /home/abner/www/abnerndr/aevus --exec bash .superpowers/sdd/plano_acao_plataforma_vendas/run.sh npm run typecheck
```

Skills solicitadas:

- `C:\Users\abner\.codex\plugins\cache\openai-curated-remote\superpowers\7.0.1\skills\subagent-driven-development\SKILL.md`
- `C:\Users\abner\.codex\plugins\cache\openai-curated-remote\superpowers\7.0.1\skills\executing-plans\SKILL.md`

Exemplo para gerar o pacote da T05, após conferir os SHAs atuais:

```powershell
wsl.exe -d Ubuntu-24.04 --cd /home/abner/www/abnerndr/aevus --exec bash /mnt/c/Users/abner/.codex/plugins/cache/openai-curated-remote/superpowers/7.0.1/skills/subagent-driven-development/scripts/review-package docs/planos/plano_acao_plataforma_vendas.md 8640321 3786471
```

Escreva scripts longos como arquivos UTF-8 sem BOM e com LF; execute-os via `--exec bash`. Evite strings longas `bash -lc` atravessando PowerShell. Para abrir Docker Desktop se a verificação precisar, use inicialização em segundo plano/Hidden. Não recrie nem limpe recursos de outros projetos.

**Primeira ação esperada no novo chat: ler estes arquivos, confirmar o commit da T05 e organizar sua revisão — não executar bootstrap, migrations iniciais ou autenticação novamente.**
# Plano de Ação — Plataforma de Vendas Multicanal (Mercado Livre, Shopee e TikTok Shop)

## 1. Visão Geral e Princípios Obrigatórios

Este plano organiza a construção de uma plataforma web de vendas de produtos com integração simplificada para **Mercado Livre**, **Shopee** e **TikTok Shop**, cálculo automático de taxas no cadastro de produtos e emissão de notas fiscais para **MEI** e **Simples Nacional**.

### Regras de Ouro para os Agentes de Implementação
- **Código simples e legível acima de tudo:** priorizar soluções diretas, funções pequenas e tipagem clara. Evitar over-engineering, padrões arquiteturais excessivos (como microserviços ou filas complexas no MVP) e abstrações sem uso imediato.
- **Facilidade de uso para o vendedor:** fluxos curtos, formulários validados em tempo real com mensagens em português e assistentes visuais para conectar cada loja.
- **Documentação viva obrigatória:** toda integração e funcionalidade entregue deve incluir documentação prática em `/docs` e um guia passo a passo dentro da própria interface explicando como obter credenciais e conectar cada marketplace.
- **Zero duplicação de regras:** usar os mesmos schemas **Zod** para validar formulários no frontend e payloads nas rotas da API.

---

## 2. Stack Tecnológica

| Camada | Tecnologia | Papel no Projeto | Referência Oficial |
| :--- | :--- | :--- | :--- |
| Runtime & Backend | Node.js + Next.js (App Router) | Aplicação fullstack enxuta (páginas + Route Handlers REST em Node.js) | — |
| Dados no Frontend | TanStack Query (React Query) | Cache, sincronização, loading/error states e mutações da API | — |
| Formulários | React Hook Form | Controle performático de formulários de produtos, taxas e notas | — |
| Validação | Zod | Schemas compartilhados entre frontend, API e integrações | — |
| Interface (UI) | shadcn/ui + Tailwind CSS | Componentes limpos, acessíveis e simples de manter | [Instalação shadcn/ui no Next.js](https://ui.shadcn.com/docs/installation/next) |
| Banco de Dados | PostgreSQL | Persistência relacional com migrations versionadas (Prisma ou Drizzle ORM) | — |
| Containers & Deploy | Docker Compose (Local e Dokploy) | Ambiente local reproduzível e deploy simplificado em produção | [Documentação Docker Compose no Dokploy](https://docs.dokploy.com/docs/core/docker-compose) |

---

## 3. Arquitetura Simplificada e Modelo de Dados

### Organização Modular Sugerida
Para manter o projeto fácil de navegar por humanos e agentes, usar um único repositório Next.js (App Router) com separação clara por domínio:
- **Interface (`src/app` e `src/components`):** páginas do painel (Dashboard, Produtos, Pedidos, Notas Fiscais, Integrações e Configurações) usando componentes do shadcn/ui.
- **Schemas Compartilhados (`src/schemas`):** validações Zod para produto, precificação, pedido, perfil fiscal e credenciais de loja.
- **Serviços de Negócio (`src/services`):** lógica pura e testável para cálculo de taxas, gestão de estoque e emissão fiscal.
- **Adapters de Marketplace (`src/integrations`):** um diretório isolado por canal (`mercadolivre`, `shopee`, `tiktok-shop`), todos implementando a mesma interface simples (`connect`, `refreshToken`, `calculateFees`, `publishProduct`, `syncStock`, `fetchOrders`, `uploadInvoice`).
- **Camada Fiscal (`src/fiscal`):** adapter desacoplado para comunicação com API REST de emissão de NF-e.
- **Documentação (`docs/`):** guias em Markdown explicando arquitetura, variáveis de ambiente, deploy no Dokploy e passo a passo de integração de cada loja.

### Entidades Principais no PostgreSQL

| Tabela | Responsabilidade | Campos-Chave Conceituais |
| :--- | :--- | :--- |
| `users` | Acesso ao painel administrativo | `id`, `name`, `email`, `password_hash`, `created_at` |
| `stores` | Lojas conectadas por canal | `id`, `channel` (ML, Shopee, TikTok), `shop_name`, `external_shop_id`, `status` |
| `marketplace_credentials` | Tokens OAuth criptografados | `store_id`, `access_token_enc`, `refresh_token_enc`, `expires_at`, `scopes` |
| `products` | Catálogo mestre interno | `id`, `sku`, `title`, `description`, `cost_price`, `base_price`, `stock`, `ncm`, `origin`, `weight_g`, `dimensions` |
| `product_listings` | Vínculo produto x marketplace | `product_id`, `store_id`, `external_item_id`, `listing_type`, `sale_price`, `estimated_fee`, `net_profit`, `sync_status` |
| `fee_rules` | Regras de taxas por canal/categoria | `channel`, `listing_type`, `commission_pct`, `fixed_fee`, `shipping_estimate`, `updated_at` |
| `orders` | Pedidos importados dos canais | `id`, `store_id`, `external_order_id`, `buyer_data`, `total_amount`, `marketplace_fee`, `status`, `invoice_id` |
| `fiscal_profiles` | Dados fiscais da empresa (MEI/Simples) | `cnpj`, `razao_social`, `ie`, `tax_regime` (MEI ou SIMPLES_NACIONAL), `crt`, `default_cfop`, `default_csosn`, `certificate_a1_enc` |
| `invoices` | Notas fiscais emitidas (NF-e) | `id`, `order_id`, `provider_ref`, `access_key`, `number`, `series`, `status`, `xml_url`, `danfe_url`, `error_message` |
| `sync_logs` | Auditoria simples de erros e sincronizações | `id`, `channel`, `action`, `status`, `payload_summary`, `error_detail`, `created_at` |

---

## 4. Especificação das Integrações e Documentação Guiada

Cada integração deve ter **duas camadas de documentação**: um arquivo técnico em `docs/integracoes/<canal>.md` e um **modal/página guiada no painel** com checklist visual para o usuário configurar a loja sem dificuldade.

### 4.1 Mercado Livre
- **Portal e Referência:** [Mercado Livre Developers](https://partners.mercadolivre.com.br/) e documentação de [Itens e Buscas](https://developers.mercadolibre.com.sv/en_us/users-addresses/items-and-searches).
- **Fluxo de Autenticação:** OAuth 2.0 com redirecionamento para callback da plataforma, armazenamento criptografado de `access_token` e `refresh_token`, e renovação automática antes da expiração.
- **Funcionalidades do Adapter:** consulta de categorias e taxas por tipo de anúncio (Clássico/Premium), criação e atualização de anúncios, sincronização de estoque, recebimento de notificações (webhooks) de novos pedidos e envio de dados da nota fiscal.
- **Guia para o Usuário (obrigatório na documentação):** como criar a conta de desenvolvedor, registrar a aplicação, copiar `APP_ID` e `CLIENT_SECRET`, configurar a URL de callback e autorizar a loja em 1 clique.

### 4.2 Shopee
- **Portal e Referência:** [Shopee Open Platform — Developer Guide](https://open.shopee.com/developer-guide/0), [Fluxo de Autorização](https://open.shopee.com/developer-guide/20), [Chamadas de API](https://open.shopee.com/developer-guide/16), [Cadastro de Produto v2 (`v2.product.add_item`)](https://open.shopee.com/documents/v2/v2.product.add_item?module=89&type=1), [Envio de NF-e via OpenAPI](https://open.shopee.com/developer-guide/382) e [Passo a Passo de Solicitação no Brasil](https://seller.br.shopee.cn/edu/article/3445).
- **Fluxo de Autenticação:** fluxo v2 da Shopee Open Platform com `partner_id`, `partner_key`, assinatura HMAC-SHA256 em cada requisição e renovação periódica de tokens por `shop_id`.
- **Funcionalidades do Adapter:** consulta de categorias e atributos obrigatórios, publicação de produtos, sincronização de preço/estoque, importação de pedidos e upload da NF-e emitida.
- **Guia para o Usuário (obrigatório na documentação):** requisitos de CNPJ/Inscrição Estadual no Brasil, criação do app na Shopee Open Platform, configuração de ambiente Sandbox vs. Produção e autorização da loja.

### 4.3 TikTok Shop
- **Portal e Referência:** [TikTok Shop Developer Guide](https://partner.tiktokshop.com/docv2/page/656559fcf4488c02dfe8ce82), [Criação do App](https://partner.tiktokshop.com/docv2/page/create-your-app), [Visão Geral de Autorização](https://partner.tiktokshop.com/docv2/page/678e3a3292b0f40314a92d75) e [Escopos de Acesso](https://partner.tiktokshop.com/docv2/page/access-scope).
- **Fluxo de Autenticação:** OAuth no TikTok Shop Partner Center usando `app_key`, `app_secret` e atenção explícita ao parâmetro `grant_type=authorized_code` exigido na troca de token (conforme documentação oficial).
- **Funcionalidades do Adapter:** seleção de escopos de produtos e pedidos, publicação/edição de catálogo, sincronização de estoque e leitura de pedidos para faturamento.
- **Guia para o Usuário (obrigatório na documentação):** cadastro no Partner Center, criação de Custom/Public App, ativação dos escopos mínimos necessários, configuração da URL de redirecionamento e autorização da loja.

---

## 5. Motor de Cálculo de Taxas e Emissor Fiscal (MEI e Simples Nacional)

### 5.1 Cálculo Automático de Taxas no Cadastro de Produtos
Ao preencher o formulário de produto, o sistema deve exibir um **painel lateral de simulação em tempo real** para cada marketplace conectado:
- **Entradas:** preço de custo, preço de venda desejado (ou margem desejada para cálculo reverso), peso/dimensões, tipo de anúncio (ex.: Clássico/Premium no ML, com/sem programa de frete grátis na Shopee) e alíquota fiscal configurada.
- **Saídas calculadas em tempo real:** comissão percentual do canal, taxa fixa por unidade (quando aplicável), estimativa de frete, imposto estimado (MEI ou Simples Nacional), **valor líquido recebido** e **margem de lucro (%)** com alerta visual caso a margem fique abaixo do mínimo definido pelo vendedor.
- **Fallback inteligente:** sempre que a API do canal disponibilizar consulta de taxa em tempo real, usar o valor da API; caso contrário, aplicar a tabela configurável em `fee_rules` (editável pelo usuário no painel).

### 5.2 Emissor de Notas Fiscais (MEI e Simples Nacional)
Para manter o código simples e confiável sem precisar lidar diretamente com assinatura XML/SOAP de cada SEFAZ estadual, utilizar uma **API REST fiscal** atrás de um adapter interno — recomendação principal: [Documentação API Focus NFe](https://doc.focusnfe.com.br/) ([NF-e para MEI e empresas](https://focusnfe.com.br/produtos/nota-fiscal-eletronica-nfe/)), acompanhando também as adequações do [Guia da Reforma Tributária na Focus NFe](https://focusnfe.com.br/guides/reforma-tributaria/).
- **Perfil MEI:** configuração simplificada com CRT específico de MEI, CSOSN padrão sem destaque de ICMS, preenchimento automático de NCM/CFOP a partir do produto e validação de dados do destinatário.
- **Perfil Simples Nacional:** configuração de CRT 1, seleção de CSOSN aplicável (ex.: 101/102/500), alíquota efetiva do anexo para cálculo de margem e envio completo dos itens do pedido.
- **Fluxo operacional:** botão "Emitir NF-e" na tela de pedidos (e opção de emissão em lote), webhook para atualizar status (`processando`, `autorizada`, `rejeitada`), exibição clara de mensagens de erro da SEFAZ, armazenamento de links de XML e DANFE (PDF) e envio automático da nota para o marketplace de origem.

---

## 6. Infraestrutura: Docker Compose Local e Dokploy

Devem existir **dois arquivos distintos e documentados**, sem misturar configurações de desenvolvimento com produção:

1. **Ambiente Local (`docker-compose.yml`):**
   - Serviços: `postgres` (PostgreSQL 16 com volume nomeado e healthcheck) e `app` (Node.js/Next.js em modo desenvolvimento ou opção de rodar o Next localmente conectando ao Postgres no Docker).
   - Inclui arquivo `.env.example` completo e comentado com todas as chaves (Banco, Criptografia de tokens, ML, Shopee, TikTok Shop e API Fiscal).
2. **Produção no Dokploy (`docker-compose.dokploy.yml` + `Dockerfile`):**
   - Build multi-stage enxuto do Next.js (modo `standalone`) para imagem leve e inicialização rápida.
   - Compatível com o roteamento automático do [Dokploy Docker Compose](https://docs.dokploy.com/docs/core/docker-compose) e [Domínios no Dokploy](https://docs.dokploy.com/docs/core/docker-compose/domains): sem mapeamento fixo de portas públicas conflitantes (expor porta interna da aplicação para o proxy Traefik do Dokploy gerenciar HTTPS/domínio automaticamente).
   - Banco PostgreSQL em rede interna isolada com volume persistente, política de restart, healthchecks e execução segura das migrations na inicialização/deploy.
   - Passo a passo em `docs/deploy-dokploy.md` seguindo o [Exemplo Oficial do Dokploy](https://docs.dokploy.com/docs/core/docker-compose/example) para conectar o repositório Git, preencher variáveis de ambiente e apontar o domínio.

---

## 7. Divisão de Tarefas para Agentes de Implementação

Cada tarefa abaixo foi desenhada para ser **autocontida**, com escopo claro, dependências explícitas e critérios de aceite objetivos.

### Fase 1 — Fundação, Banco de Dados e Infraestrutura

#### `T01` — Bootstrap do Projeto Next.js, shadcn/ui e Padrões Base
- **Agente sugerido:** Frontend / Fullstack Base
- **Dependências:** Nenhuma
- **Escopo:** Inicializar projeto Next.js (App Router + TypeScript), configurar Tailwind CSS e [shadcn/ui](https://ui.shadcn.com/docs/installation/next), instalar e configurar TanStack Query (`QueryClientProvider`), React Hook Form e Zod. Criar layout base limpo (sidebar + header + páginas placeholder) e utilitários de resposta padronizada da API.
- **Critérios de aceite:** Aplicação sobe sem erros de TypeScript ou lint; componentes básicos do shadcn/ui (Button, Input, Form, Card, Table, Dialog, Tabs, Badge, Toast) instalados; estrutura de pastas definida e documentada no `README.md`.

#### `T02` — Modelagem PostgreSQL, ORM e Migrations
- **Agente sugerido:** Backend / Banco de Dados
- **Dependências:** `T01`
- **Escopo:** Configurar ORM (Prisma ou Drizzle) conectado ao PostgreSQL; criar o schema completo das tabelas descritas na Seção 3 (`users`, `stores`, `marketplace_credentials`, `products`, `product_listings`, `fee_rules`, `orders`, `fiscal_profiles`, `invoices`, `sync_logs`); criar seed inicial com regras padrão de taxas editáveis; criar helper simples de criptografia simétrica (AES-256-GCM) para tokens OAuth e certificado A1.
- **Critérios de aceite:** Migrations rodam de forma limpa em banco vazio; seed popula regras iniciais sem duplicar registros; serviço de criptografia tem testes unitários validando ida e volta.

#### `T03` — Docker Compose Local e Docker Compose para Dokploy
- **Agente sugerido:** DevOps / Infraestrutura
- **Dependências:** `T01`, `T02`
- **Escopo:** Criar `Dockerfile` multi-stage otimizado para Next.js standalone, `docker-compose.yml` (local), `docker-compose.dokploy.yml` (produção Dokploy), `.env.example` comentado e documentação `docs/deploy-dokploy.md`.
- **Critérios de aceite:** `docker compose up` local sobe Postgres + app com healthcheck verde; `docker-compose.dokploy.yml` valida sem erros de sintaxe, não expõe porta do Postgres externamente e segue as recomendações de rede e domínio do Dokploy.

---

### Fase 2 — Autenticação, Catálogo de Produtos e Calculador de Taxas

#### `T04` — Autenticação Simples e Configurações da Loja
- **Agente sugerido:** Backend / Fullstack
- **Dependências:** `T02`
- **Escopo:** Implementar login/cadastro enxuto com sessão segura (cookies HTTP-only) e proteção das rotas do painel e API. Criar tela de configurações gerais (margem mínima de alerta, alíquota padrão de imposto).
- **Critérios de aceite:** Rotas privadas bloqueiam acesso não autenticado; usuário consegue criar conta, fazer login/logout e salvar preferências gerais com validação Zod.

#### `T05` — Motor de Cálculo de Taxas e Precificação (Regras de Negócio)
- **Agente sugerido:** Backend / Regras de Negócio
- **Dependências:** `T02`
- **Escopo:** Implementar serviço puro de cálculo de taxas em `src/services/pricing` (comissão %, taxa fixa, frete estimado, imposto MEI/Simples, lucro líquido, margem % e cálculo reverso de preço sugerido). Criar endpoints CRUD para consultar e editar `fee_rules` por canal.
- **Critérios de aceite:** Testes unitários cobrindo cenários de Mercado Livre, Shopee, TikTok Shop, MEI e Simples Nacional; respostas determinísticas com arredondamento monetário correto em centavos.

#### `T06` — CRUD de Produtos com Simulador de Taxas em Tempo Real
- **Agente sugerido:** Frontend + API
- **Dependências:** `T04`, `T05`
- **Escopo:** Criar endpoints REST de produtos validados com Zod e telas em shadcn/ui (listagem com busca/filtro, cadastro e edição) usando React Hook Form + Zod + TanStack Query. Integrar no formulário de produto o card lateral em tempo real que recalcula taxas, valor líquido e margem para cada marketplace enquanto o usuário digita custo e preço.
- **Critérios de aceite:** Cadastro/edição valida SKU, NCM, estoque e valores com mensagens claras; simulador atualiza instantaneamente sem travar a digitação; alterações invalidam o cache do TanStack Query corretamente.

---

### Fase 3 — Integrações com Marketplaces (Paralelizável)

#### `T07` — Contrato Comum de Integrações e Tela Central "Minhas Lojas"
- **Agente sugerido:** Arquitetura / Frontend
- **Dependências:** `T04`
- **Escopo:** Definir interface TypeScript única para todos os marketplaces (`MarketplaceAdapter`), registro de logs em `sync_logs` e página `/integracoes` com cards para Mercado Livre, Shopee e TikTok Shop mostrando status (Conectado/Desconectado), botão "Conectar Loja", botão "Testar Conexão" e acesso ao guia passo a passo de cada canal.
- **Critérios de aceite:** Estrutura plugável pronta para receber os 3 adapters sem alterar a interface principal; logs de erro ficam visíveis de forma amigável para o usuário.

#### `T08` — Integração Mercado Livre + Documentação Passo a Passo
- **Agente sugerido:** Especialista Integração ML
- **Dependências:** `T07`, `T06`
- **Escopo:** Implementar adapter do Mercado Livre: fluxo OAuth 2.0 + refresh automático, consulta de taxas/categorias, publicação e atualização de anúncios a partir do catálogo interno, sincronização de estoque e endpoint de webhook para novos pedidos. Escrever `docs/integracoes/mercado-livre.md` e preencher o guia visual no painel.
- **Critérios de aceite:** Fluxo OAuth completo salva tokens criptografados; produto cadastrado localmente pode ser publicado/vinculado ao ML; webhook registra pedido na tabela `orders`; documentação cobre criação do app até o primeiro anúncio.

#### `T09` — Integração Shopee + Documentação Passo a Passo
- **Agente sugerido:** Especialista Integração Shopee
- **Dependências:** `T07`, `T06`
- **Escopo:** Implementar adapter da Shopee v2: geração de assinatura HMAC-SHA256, fluxo OAuth e refresh de tokens, publicação de produtos (`v2.product.add_item`), atualização de estoque/preço, busca de pedidos e função para envio de NF-e via OpenAPI. Escrever `docs/integracoes/shopee.md` e preencher o guia visual no painel.
- **Critérios de aceite:** Assinatura HMAC validada em testes unitários; conexão com ambiente sandbox/produção funcional; pedidos sincronizados em `orders`; documentação inclui requisitos brasileiros (CNPJ/IE) e passo a passo de autorização.

#### `T10` — Integração TikTok Shop + Documentação Passo a Passo
- **Agente sugerido:** Especialista Integração TikTok Shop
- **Dependências:** `T07`, `T06`
- **Escopo:** Implementar adapter do TikTok Shop: autenticação OAuth (respeitando `grant_type=authorized_code`), assinatura de requisições, publicação/atualização de produtos, sincronização de estoque e importação de pedidos. Escrever `docs/integracoes/tiktok-shop.md` e preencher o guia visual no painel.
- **Critérios de aceite:** Troca e renovação de token funcionando conforme documentação do Partner Center; vínculo produto-anúncio salvo em `product_listings`; documentação explica criação do app, escopos e callback.

---

### Fase 4 — Gestão de Pedidos e Emissor Fiscal (MEI e Simples Nacional)

#### `T11` — Painel Unificado de Pedidos e Baixa Automática de Estoque
- **Agente sugerido:** Fullstack
- **Dependências:** `T07` (e integra progressivamente `T08`, `T09`, `T10`)
- **Escopo:** Criar tela unificada de pedidos com filtros por canal e status (usando TanStack Query), detalhe do pedido (itens, comprador, taxas cobradas, lucro real) e sincronização de baixa de estoque entre canais quando uma venda é confirmada.
- **Critérios de aceite:** Pedidos dos 3 canais aparecem em formato padronizado; ao confirmar venda, estoque interno é atualizado e disparada atualização para os demais canais vinculados.

#### `T12` — Configuração Fiscal (MEI e Simples Nacional)
- **Agente sugerido:** Backend / Fiscal
- **Dependências:** `T04`
- **Escopo:** Criar formulário validado com Zod + React Hook Form para cadastro do `fiscal_profiles`: seleção de regime (**MEI** ou **Simples Nacional**), CNPJ, Inscrição Estadual, endereço fiscal, CRT automático por regime, CFOP/CSOSN padrão e upload seguro do certificado digital A1 (com armazenamento criptografado).
- **Critérios de aceite:** Ao alternar entre MEI e Simples Nacional, os campos fiscais e defaults (CRT/CSOSN) se ajustam automaticamente; upload do certificado valida extensão e senha antes de salvar.

#### `T13` — Emissão de NF-e, Webhook Fiscal e Envio ao Marketplace
- **Agente sugerido:** Backend / Fiscal
- **Dependências:** `T11`, `T12`
- **Escopo:** Implementar adapter fiscal REST (Focus NFe como padrão) para emitir NF-e modelo 55 a partir de um pedido, consultar status, receber webhook de autorização/rejeição, cancelar nota quando permitido e baixar XML/DANFE. Integrar disparo automático do envio da NF-e autorizada de volta para o marketplace de origem (ML, Shopee, TikTok Shop).
- **Critérios de aceite:** Emissão em ambiente de homologação gera registro em `invoices` com chave de acesso, XML e DANFE; rejeições da SEFAZ aparecem traduzidas em linguagem simples na tela de pedidos; botão de reenvio manual funciona em caso de falha temporária.

---

### Fase 5 — Dashboard, Polimento, Documentação Final e Validação

#### `T14` — Dashboard Resumido (Vendas, Taxas e Margem Real)
- **Agente sugerido:** Frontend
- **Dependências:** `T11`, `T13`
- **Escopo:** Criar tela inicial objetiva com cards de resumo (faturamento bruto, total de taxas por canal, lucro líquido estimado, pedidos pendentes de NF-e e alertas de estoque baixo) usando TanStack Query e componentes simples do shadcn/ui.
- **Critérios de aceite:** Carregamento com skeletons limpos, filtro de período (7, 30, 90 dias) e consistência entre números do dashboard e tabela de pedidos.

#### `T15` — Revisão Geral de Documentação, Testes e Checklist de Deploy
- **Agente sugerido:** QA / Tech Writer
- **Dependências:** Todas as tarefas anteriores (`T01` a `T14`)
- **Escopo:** Revisar `README.md`, `docs/arquitetura.md`, `docs/integracoes/*.md`, `docs/fiscal-mei-simples.md` e `docs/deploy-dokploy.md`. Executar bateria de testes (validações Zod, cálculo de taxas, criptografia, smoke test das rotas principais) e validar subida limpa nos dois Docker Compose (local e Dokploy).
- **Critérios de aceite:** Qualquer desenvolvedor consegue subir o projeto localmente em menos de 5 minutos seguindo o `README.md`; todas as integrações possuem guia passo a passo completo; zero segredos hardcoded no repositório.

---

## 8. Mapa de Execução e Paralelismo para Agentes

| Onda | Tarefas em Paralelo | Objetivo da Onda |
| :--- | :--- | :--- |
| **Onda 1** | `T01` | Criar esqueleto Next.js + shadcn/ui + TanStack Query + RHF + Zod |
| **Onda 2** | `T02`, `T04` (após schema base) | Banco PostgreSQL, migrations, criptografia e login |
| **Onda 3** | `T03`, `T05`, `T07`, `T12` | Docker/Dokploy, motor de taxas, base de integrações e perfil fiscal |
| **Onda 4** | `T06`, `T11` | CRUD de produtos com simulador de taxas + painel de pedidos |
| **Onda 5** | `T08`, `T09`, `T10`, `T13` | 3 integrações de marketplaces em paralelo + emissor de NF-e |
| **Onda 6** | `T14`, `T15` | Dashboard final, revisão de documentação e testes ponta a ponta |

---

## 9. Checklist Rápido de Aceite Antes de Encerrar Cada Tarefa

- O código está simples, legível e sem bibliotecas desnecessárias fora da stack definida?
- Todos os formulários usam React Hook Form + Zod e as requisições no cliente usam TanStack Query?
- Credenciais OAuth e certificado A1 estão criptografados no banco e nunca aparecem em logs?
- A documentação correspondente (`README.md` ou `/docs`) foi atualizada junto com a entrega?
- A tarefa funciona tanto no `docker-compose.yml` local quanto no `docker-compose.dokploy.yml`?

# Banco de dados

## Preparação local

1. Disponibilize um PostgreSQL 16 com um banco vazio.
2. Copie `.env.example` para `.env.local` e ajuste `DATABASE_URL` para a conexão local.
3. Gere a chave com `openssl rand -base64 32` e preencha `CREDENTIAL_ENCRYPTION_KEY` para usar a criptografia de credenciais.
4. Instale as dependências com `npm ci` e execute os comandos abaixo na raiz do projeto.

```bash
npm run db:migrate
```

`db:migrate` aplica as migrations do Prisma e, em seguida, o seed. O seed cria o administrador (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`) se o e-mail ainda não existir e insere os quatro exemplos de taxa que faltarem. A subida do Next.js repete o seed, que é idempotente e não troca a senha de uma conta já criada. `npm run db:seed` executa só o seed.

Os comandos aceitam variáveis já exportadas ou carregadas de `.env` e `.env.local`. A variável exportada tem prioridade, seguida pelo valor em `.env.local`. Execute as migrations uma vez por implantação, antes de iniciar a aplicação.

O modelo fica em [prisma/schema.prisma](../prisma/schema.prisma). Para uma mudança de schema, rode `npx prisma migrate dev --name descricao-da-mudanca`, revise o SQL e versione a pasta nova em `prisma/migrations`. O SQL inicial também guarda checks, o índice `lower(email)`, o índice parcial de `provider_ref` e `UNIQUE NULLS NOT DISTINCT` em `fee_rules`. Não aceite um diff que apague esses objetos. Um banco que já recebeu as migrations antigas do Drizzle é marcado como baseline da migration inicial; só a coluna `users.role` é aplicada em seguida.

## Dados e escopo

| Entidades | Contrato |
| --- | --- |
| `users`, `sessions`, `user_preferences` | E-mail único sem distinção entre maiúsculas e minúsculas. Papel `admin` ou `seller`. Sessões persistem o hash do token e sua validade. O tema padrão é `system`. |
| `stores`, `marketplace_credentials` | Canais `mercado_livre`, `shopee` e `tiktok_shop`. A conta externa pode ser preenchida ao conectar a loja. Cada loja tem até um registro de credenciais. |
| `products`, `product_listings` | SKU único por usuário. Imagens são URLs. Peso em gramas e dimensões em centímetros. Um anúncio por par produto e loja, com categoria, atributos e metadados de publicação. Colunas `stock_sync_*` guardam quantidade desejada, versão monotônica e erro/pendência da sincronização de estoque entre canais. |
| `fee_rules` | Uma regra por usuário, canal, tipo de anúncio e categoria. `categoryId = null` indica a regra geral daquele tipo. O seed insere quatro exemplos com `ownerId = null` e `exampleLabel` preenchido. |
| `orders`, `order_items` | Pedido externo único por loja e linha externa única por pedido. Itens registram quantidade, preço unitário, custo unitário quando conhecido e produto interno quando mapeado. |
| `fiscal_profiles`, `focus_issuers`, `invoices` | Perfil fiscal + A1 criptografado; emissor Focus por CNPJ com token de emissão criptografado; notas com `provider_ref` único, status e fila de entrega ao marketplace (`delivery_status`/`delivery_due_at`). |
| `sync_logs` | Logs por usuário, com loja opcional. Registre resumos próprios para auditoria e filtre credenciais e dados pessoais antes de persistir. |

Use `getDb()` de `@/db/client` nas rotas e serviços do servidor. Restrinja as leituras e escritas dos dados do vendedor pelo `ownerId` obtido da sessão. As chaves estrangeiras compostas também validam o proprietário ao vincular registros. Os serviços preenchem `updatedAt` ao atualizar registros.

Valores monetários ficam em centavos inteiros de BRL. Por exemplo, R$ 19,90 corresponde a `1990`. Comissões ficam em pontos-base, de `0` a `10000`. Uma comissão de 12,5% corresponde a `1250`. Lucro líquido pode ser negativo. Identificadores dos marketplaces, CNPJ, número e série da nota são textos para preservar o valor integral.

O seed pode ser reaplicado e preserva registros existentes. Para personalizar um exemplo, copie seus valores para uma regra do vendedor com `ownerId` da sessão e `exampleLabel = null`. Os quatro exemplos usam valores ilustrativos para simulação.

Ao importar pedidos, use `(storeId, externalOrderId)` para deduplicar o pedido e `(orderId, externalLineId)` para deduplicar cada linha. Quando o fornecedor omitir o identificador da linha, derive uma chave estável com base nos dados da integração. Na mesma transação em que baixar estoque, atualize `stockAppliedAt` apenas se ainda estiver nulo e confira se a atualização afetou uma linha antes de modificar o estoque. Para excluir um produto com histórico, desvincule `productId` dos itens na mesma transação e preserve os demais dados da compra.

## Credenciais

Use `getCredentialCipher()` de `@/lib/credential-crypto` no servidor. `encrypt` aceita um token como string ou o certificado como `Buffer`. Grave a string retornada nas colunas `*Enc`. `decrypt` retorna um `Buffer`. Para tokens e senha do certificado, converta o resultado com `.toString("utf8")`.

O formato `v1.<nonce>.<tag>.<ciphertext>` usa AES-256-GCM e campos Base64URL. A variável `CREDENTIAL_ENCRYPTION_KEY` usa Base64 padrão e deve decodificar exatamente 32 bytes. Guarde a chave junto ao plano de recuperação do banco. Para substituir uma chave em uso, preserve a chave anterior até recriptografar as credenciais existentes.

## Testes com PostgreSQL

Em um banco de testes que já recebeu as migrations, configure `TEST_DATABASE_URL` e execute `npm test`. Os testes de integridade criam dados apenas dentro de transações revertidas ao fim de cada caso; o helper libera (e descarta, se o `ROLLBACK` falhar) o client do pool para não travar `pool.end()`. Sem essa variável, a suíte executa os testes unitários.

## Administrador

O seed usa `ADMIN_EMAIL`, `ADMIN_PASSWORD` e `ADMIN_NAME`. Fora de produção, a omissão da senha usa `altere-esta-senha`. Em `NODE_ENV=production` a senha é obrigatória. A aba **Usuários** aparece só para `admin` e cria contas `seller` ou `admin`. O cadastro público continua criando vendedores.

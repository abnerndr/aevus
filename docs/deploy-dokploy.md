# Deploy no Dokploy

## Serviço e configuração

1. No Dokploy, abra o projeto, crie um serviço **Compose** e escolha **Docker Compose** como tipo.
2. Em **General**, selecione **GitHub** ou **Git**, conecte o repositório Aevus e informe a branch que contém a versão a publicar. Defina o **Compose Path** como `./docker-compose.dokploy.yml` e salve. [Exemplo oficial do Dokploy](https://docs.dokploy.com/docs/core/docker-compose/example)
3. Em **Environment**, configure as variáveis da tabela abaixo. O Dokploy disponibiliza os valores para a interpolação no Compose e o arquivo repassa ao contêiner apenas as chaves usadas por cada serviço. [Configuração de ambiente no Dokploy](https://docs.dokploy.com/docs/core/docker-compose#environment)

### Lista final de ENVs (só plataforma)

Não existem variáveis por loja/tenant. Tokens OAuth das lojas, `shop_cipher`, certificado A1 e tokens Focus por CNPJ ficam no PostgreSQL, criptografados com `CREDENTIAL_ENCRYPTION_KEY`.

| Variável | Obrigatória | Valor |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | Sim | Gere com `openssl rand -hex 32`. O Compose usa a senha para o banco `aevus` e monta a URL interna em `postgres:5432`. |
| `APP_URL` | Sim | Origem canônica, ex.: `https://aevus.seudominio.com.br`. Mesmo protocolo/host do domínio Dokploy (redirect OAuth e cookies). |
| `CREDENTIAL_ENCRYPTION_KEY` | Sim | Uma vez com `openssl rand -base64 32`. Preserve entre deploys. |
| `ADMIN_EMAIL` | Sim | E-mail do administrador criado pelo seed. |
| `ADMIN_PASSWORD` | Sim | Senha inicial. O seed não troca se o e-mail já existir. |
| `ADMIN_NAME` | Não | Padrão: `Administrador`. |
| `ML_APP_ID` / `ML_CLIENT_SECRET` | Para ML | App único da plataforma no [Mercado Livre Partners](https://partners.mercadolivre.com.br/). Redirect: `{APP_URL}/api/integracoes/mercado_livre/callback`. |
| `SHOPEE_PARTNER_ID` / `SHOPEE_PARTNER_KEY` | Para Shopee | Partner app único no [Open Platform](https://open.shopee.com/). Callback: `{APP_URL}/api/integracoes/shopee/callback`. |
| `SHOPEE_SANDBOX` | Não | `true` só em sandbox. |
| `SHOPEE_API_BASE_URL` | Não | Compose Dokploy inicia no sandbox se omitido; produção: `https://partner.shopeemobile.com`. |
| `TIKTOK_SHOP_APP_KEY` / `TIKTOK_SHOP_APP_SECRET` / `TIKTOK_SHOP_SERVICE_ID` | Para TikTok | App SELLER no [Partner Center](https://partner.tiktokshop.com/). Callback: `{APP_URL}/api/integracoes/tiktok_shop/callback`. |
| `FOCUS_NFE_MASTER_TOKEN` | Para NF-e | Token administrativo Focus (`/empresas`). Não emite NF-e. |
| `FOCUS_NFE_TOKEN` | Não | Alias legado do master. |
| `FOCUS_NFE_ENVIRONMENT` | Não | Padrão `homologacao`. |
| `FOCUS_NFE_WEBHOOK_SECRET` | Para webhook Focus | Segredo de `POST /api/webhooks/focus-nfe`. |
| `INVOICE_DELIVERY_WORKER_SECRET` | Para envio NF-e | Mesmo valor no `app` e no `invoice-delivery-worker`. |
| `INVOICE_DELIVERY_POLL_MS` | Não | Padrão `30000`. |
| `ML_ALLOW_INVOICE_UPLOAD` / `SHOPEE_ALLOW_INVOICE_UPLOAD` / `TIKTOK_SHOP_ALLOW_INVOICE_UPLOAD` | Não | Só com XML autorizado de produção. |

Modelo completo comentado: [`.env.example`](../.env.example).

Mantenha as implantações do mesmo ambiente no mesmo serviço Compose para preservar o volume nomeado `postgres_data`. Alterar `POSTGRES_PASSWORD` no Dokploy após inicializar o volume exige atualizar também a senha do usuário no PostgreSQL.

## Domínio e HTTPS

1. Aponte o registro DNS do domínio para o servidor Dokploy.
2. Em **Domains**, selecione **Add Domain**. Informe o domínio e escolha serviço `app`, porta do contêiner `3000` e caminho `/`. Ative HTTPS com Let's Encrypt. [Domínios no Docker Compose](https://docs.dokploy.com/docs/core/docker-compose/domains)
3. Abra **Preview Compose**. Confira se o Traefik recebeu as regras do domínio e se o serviço `app` ganhou a rede do proxy preservando `database` e `default`. Mantenha `postgres` e `migrate` somente na rede privada `database`. Para esse arranjo, use a configuração padrão do Dokploy com **Isolated Deployments** desativado. A rede interna do arquivo já isola o banco e a rede `default` permite a saída do app para as APIs dos provedores.
4. Clique em **Deploy**. Abra o domínio em HTTPS e verifique `GET /api/health`. A rota retorna `200` quando o app consulta o banco e `503` quando ele fica indisponível. Confira também o redirecionamento HTTP para HTTPS e aplique o ajuste no Traefik se o servidor ainda aceitar acesso HTTP. [Guia de produção do Dokploy](https://docs.dokploy.com/docs/core/guides/production-hardening#5-traefik--networking)

## Deploy automático a cada push

Com o provedor **GitHub** e a GitHub App do Dokploy, cada push na branch escolhida no serviço dispara um deploy. Push em outra branch não publica. [GitHub no Dokploy](https://docs.dokploy.com/docs/core/github)

Para Git, GitLab, Bitbucket ou Gitea, ative **Auto Deploy** na aba General e cadastre a Webhook URL do Dokploy no repositório. A branch do webhook precisa ser a mesma branch do serviço. [Auto Deploy](https://docs.dokploy.com/docs/core/auto-deploy)

Cada deploy repete a ordem do Compose, sem comando extra:

1. `postgres` fica saudável.
2. `migrate` aplica as migrations do Prisma e o seed (administrador e exemplos de taxa) e precisa terminar com código zero.
3. `app` só inicia depois disso. Na subida, o Next.js repete o seed; ele não recria o administrador nem troca a senha.
4. `invoice-delivery-worker` só inicia depois que `/api/health` do app responde.

Se `migrate` falhar, o app não sobe. Veja o log desse serviço, corrija e faça o deploy de novo. O volume `postgres_data` permanece.

## Worker de envio de NF-e

O Compose sobe o serviço `invoice-delivery-worker` junto do `app`. Ele chama `POST /api/internal/invoice-delivery` com `INVOICE_DELIVERY_WORKER_SECRET` em intervalo configurável (`INVOICE_DELIVERY_POLL_MS`, padrão 30s). Os jobs ficam no PostgreSQL (`invoices.delivery_status` / `delivery_due_at`), então o atraso de 5 minutos da Shopee e os retries sobrevivem a restart do contêiner. Sem o segredo, o processo do worker encerra na inicialização e o app responde `503` na rota interna. Falhas pontuais de tick são logadas; o loop retenta no próximo intervalo. Defina o mesmo segredo no serviço `app` e no worker.

Homologação Focus (`FOCUS_NFE_ENVIRONMENT=homologacao`) **não** envia XML aos marketplaces de produção; o status fica `blocked_homolog` até haver emissão de produção e as flags `*_ALLOW_INVOICE_UPLOAD`.

## Migrations e dados

O serviço `migrate` espera o PostgreSQL ficar saudável e executa `prisma migrate deploy` e o seed no mesmo processo. O Compose só inicia o app depois que esse serviço termina com sucesso. A imagem da migration inclui o Prisma Client e o `tsx`. O app usa a imagem standalone do Next.js, com usuário sem privilégios administrativos.

Não rode o seed à parte. Ele já cria o administrador de `ADMIN_EMAIL` e os quatro exemplos de taxa. Um novo deploy não apaga esses dados.

Aplique novas migrations pelo mesmo serviço Dokploy e faça um backup lógico com `pg_dump` antes de alterar o schema em produção. Use o volume nomeado para persistência e siga as orientações de recuperação do Dokploy. Se o deploy falhar, confira os logs de `postgres` e `migrate`, corrija a causa e repita o deploy com o volume existente. [Guia de produção do Dokploy](https://docs.dokploy.com/docs/core/guides/production-hardening#6-database)

O PostgreSQL tem armazenamento em volume e a aplicação escuta na porta interna `3000`. O Traefik recebe as conexões públicas em HTTP e HTTPS. Para verificar a configuração com Docker Compose fora do Dokploy, forneça os valores obrigatórios em um arquivo de ambiente local e execute:

```bash
docker compose --env-file .env.dokploy -f docker-compose.dokploy.yml config --quiet
```

Serviços do `docker-compose.dokploy.yml`: `postgres`, `migrate`, `app`, `invoice-delivery-worker`. Dockerfile com targets `development`, `migration`, `build`/`production` e `worker`.

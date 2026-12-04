# Deploy no Dokploy

## Serviço e configuração

1. No Dokploy, abra o projeto, crie um serviço **Compose** e escolha **Docker Compose** como tipo.
2. Em **General**, selecione **GitHub** ou **Git**, conecte o repositório Aevus e informe a branch que contém a versão a publicar. Defina o **Compose Path** como `./docker-compose.dokploy.yml` e salve. [Exemplo oficial do Dokploy](https://docs.dokploy.com/docs/core/docker-compose/example)
3. Em **Environment**, configure as variáveis abaixo. O Dokploy disponibiliza os valores para a interpolação no Compose e o arquivo repassa ao contêiner apenas as chaves usadas por cada serviço. [Configuração de ambiente no Dokploy](https://docs.dokploy.com/docs/core/docker-compose#environment)

| Variável | Valor |
| --- | --- |
| `POSTGRES_PASSWORD` | Gere com `openssl rand -hex 32`. O Compose usa a senha para inicializar o banco `aevus` e montar a URL interna em `postgres:5432`. |
| `APP_URL` | Origem canônica do app, por exemplo `https://aevus.seudominio.com.br`. Use o mesmo protocolo e host do domínio cadastrado. |
| `CREDENTIAL_ENCRYPTION_KEY` | Gere uma vez com `openssl rand -base64 32`. Guarde essa chave junto ao plano de recuperação e preserve seu valor entre deploys. |
| `ADMIN_EMAIL` | E-mail do administrador criado pelo seed. Obrigatório: o Compose não sobe sem esse valor. |
| `ADMIN_PASSWORD` | Senha inicial desse administrador. Obrigatória. O seed não troca a senha se o e-mail já existir. |
| `ADMIN_NAME` | Opcional. Sem valor, o nome fica `Administrador`. |
| Variáveis de integração | Preencha as chaves do [modelo de ambiente](../.env.example) à medida que configurar os provedores. O valor inicial de `SHOPEE_API_BASE_URL` aponta para o sandbox. Use `FOCUS_NFE_ENVIRONMENT=homologacao` para testar a emissão fiscal. |
| `FOCUS_NFE_MASTER_TOKEN` | Token administrativo Focus para cadastrar/atualizar emissores (`/empresas`). Não use para emitir NF-e. |
| `FOCUS_NFE_WEBHOOK_SECRET` | Segredo do webhook `POST /api/webhooks/focus-nfe`. |
| `INVOICE_DELIVERY_WORKER_SECRET` | Segredo do worker que processa envio da NF-e autorizada aos marketplaces (inclui atraso de 5 min da Shopee). |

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

O PostgreSQL tem armazenamento em volume e a aplicação escuta na porta interna `3000`. O Traefik recebe as conexões públicas em HTTP e HTTPS. Para verificar a configuração com Docker Compose fora do Dokploy, forneça os três valores obrigatórios em um arquivo de ambiente local e execute o comando abaixo.

```bash
docker compose --env-file .env.dokploy -f docker-compose.dokploy.yml config --quiet
```

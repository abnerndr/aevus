# Conta e preferências da loja

## Preparar o ambiente

1. Configure `DATABASE_URL` e aplique as migrations com `npm run db:migrate`. O Compose executa as migrations antes de iniciar o aplicativo.
2. Configure `APP_URL` com a origem que você abre no navegador, incluindo a porta quando houver. No desenvolvimento, o padrão é `http://localhost:3000`. Se você usa `127.0.0.1` ou outra porta, atualize o valor para corresponder ao endereço usado.
3. Em produção, configure a origem HTTPS do domínio. O cookie de sessão em produção contém o atributo `Secure`. Use HTTPS ou localhost com um navegador atual para disponibilizar a Web Locks API e coordenar login e saída entre abas. [Web Locks API](https://www.w3.org/TR/web-locks/)

Os passos para iniciar PostgreSQL e Next.js estão no [README](../README.md). Para configurar domínio e TLS em produção, consulte o [guia do Dokploy](deploy-dokploy.md).

## Criar conta e ajustar a operação

1. Abra o app e escolha **Criar conta**. Informe nome, e-mail e uma senha de 8 a 128 caracteres. Ao finalizar, o painel abre com a sessão ativa.
2. Escolha **Configurações** e localize **Preferências gerais**.
3. Ajuste a **Margem mínima de alerta** para definir o limite abaixo do qual você quer receber alertas de margem baixa. A **Alíquota padrão de imposto** é a referência usada para estimar impostos nos cálculos de margem.
4. Informe percentuais de 0 a 100, com até duas casas decimais. Por exemplo, digite `10,25` para 10,25%. Selecione **Salvar preferências**. Uma conta sem preferências começa com 0% nos dois campos.
5. Selecione **Sair** no cabeçalho para encerrar a sessão deste navegador. Se a sessão mudar em outra aba durante uma edição, a tela pedirá que você recarregue a página antes de continuar.

## Sessões e API

A senha usa scrypt assíncrono com salt aleatório. O navegador recebe um token opaco de 256 bits em um cookie `HttpOnly` e `SameSite=Lax`, com caminho `/`. O PostgreSQL guarda o hash SHA-256 do token e o prazo da sessão, que é de sete dias a partir do login ou cadastro. Um login válido emite outro token e revoga o token anterior apresentado pelo mesmo navegador. Sair revoga a sessão do token enviado. A resposta expira o cookie após uma revogação bem-sucedida. O navegador coordena cadastro, login e saída entre abas pela Web Locks API até receber a resposta que atualiza o cookie. Sessões de outros navegadores continuam independentes.

| Método e rota | Dados |
| --- | --- |
| `POST /api/auth/cadastro` | Recebe `name`, `email` e `password`. Responde 201, identifica a conta e inicia a sessão. |
| `POST /api/auth/login` | Recebe `email` e `password`. Responde 200, identifica a conta e inicia uma sessão. |
| `POST /api/auth/logout` | Revoga a sessão atual e remove o cookie. |
| `GET /api/configuracoes` | Retorna as preferências da conta autenticada e a identidade pública da sessão no cabeçalho `X-Aevus-Session-Id`. |
| `PUT /api/configuracoes` | Salva `minimumMarginBps` e `defaultTaxRateBps` da conta autenticada. Envie a identidade da sessão que carregou a edição em `X-Aevus-Session-Id`. |

As respostas seguem o [contrato do painel](base-do-painel.md). Login e cadastro retornam somente `id`, `name` e `email` da conta. As requisições de escrita usam `Origin` igual à origem de `APP_URL`. Requisições privadas com sessão ausente, vencida ou revogada recebem 401. A rota `GET /api/health` permanece pública para o monitoramento do ambiente.

A identidade pública é o UUID da linha da sessão. O cookie continua sendo a credencial que autentica a requisição. Um cabeçalho informado para outra sessão retorna 409 com o código `SESSAO_ALTERADA`. O PUT retorna 428 quando a identidade obrigatória está ausente.

Um ponto-base equivale a 0,01 ponto percentual. A API e o PostgreSQL usam inteiros de 0 a 10.000 pontos-base. Por exemplo, `1025` representa 10,25%.

## Reutilizar em novas rotas

- Use `withSession(request, async (user) => ...)` de `@/lib/auth/route` nas rotas privadas que usam o cookie. Ele valida a sessão, a origem para métodos de escrita e define `Cache-Control: no-store`. Restrinja a consulta ou escrita a `user.id` como `ownerId`. Para obter a sessão em um Server Component próximo dos dados, use `requirePanelUser()` de `@/lib/auth/session`.
- Em um Server Component, use `requirePanelSession()` de `@/lib/auth/session` para obter `{ id, user }`. Passe o `id` público ao formulário e use-o na chave de cache e no cabeçalho `sessionIdentityHeader` de `@/lib/auth/session-identity`. `withSession` verifica esse cabeçalho quando fornecido. Para torná-lo obrigatório ao salvar, use `{ requireSessionIdentity: true }` no terceiro argumento. O segundo argumento do callback recebe o UUID da sessão autenticada.
- Use `getGeneralPreferences(ownerId)` de `@/lib/general-preferences` para ler as taxas com um `ownerId` já autorizado. Os schemas de login, cadastro e preferências ficam em `src/schemas`. Os campos percentuais do formulário e o payload da API compartilham a validação dos pontos-base.
- Execute os testes de integração em um banco de teste com as migrations aplicadas e `TEST_DATABASE_URL` definido. O guia do banco inclui os [passos para criar o banco de testes](banco-de-dados.md).

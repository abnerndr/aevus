# Configuração fiscal (MEI e Simples Nacional)

## O que este cadastro faz

Na página **Configurações**, a seção **Configuração fiscal** guarda o perfil usado na emissão de NF-e modelo 55 para **MEI** ou **Simples Nacional**:

- Regime e CRT automático (MEI = 4, Simples Nacional = 1)
- CNPJ (numérico ou alfanumérico), razão social e Inscrição Estadual
- Endereço fiscal com código IBGE do município
- CFOP e CSOSN padrão configuráveis pelo vendedor ou contador
- Upload do certificado digital A1 (PKCS#12), validado e criptografado

A **alíquota padrão de imposto** usada nos cálculos de margem continua em **Preferências gerais**. Este formulário não cria um segundo percentual.

## CNPJ alfanumérico

O CNPJ mantém 14 caracteres. Letras maiúsculas são aceitas nas 12 primeiras posições; os dois dígitos verificadores usam o algoritmo oficial com valor ASCII − 48. Exemplos válidos de verificação: `11.222.333/0001-81` e `12.ABC.345/01DE-35`.

## Certificado A1

1. Exporte o certificado A1 em `.pfx` ou `.p12`.
2. Informe a senha correta do arquivo.
3. O servidor valida a estrutura do PKCS#12 (senha, presença de chave privada e certificado, tamanho e datas de validade). A extensão do arquivo sozinha não basta.
4. Se o CNPJ do subject do certificado estiver disponível e for diferente do CNPJ do perfil, o PUT é rejeitado com `CNPJ_DIVERGENTE` (mensagem em português).
5. Certificado e senha são armazenados com AES-256-GCM (`CREDENTIAL_ENCRYPTION_KEY`) e nunca voltam nas respostas GET nem nos logs de sucesso.
6. A validação local é **estrutural**. A cadeia de confiança da autoridade certificadora é responsabilidade do provedor fiscal na emissão. Se a reinspeção no GET falhar (decrypt/PKCS#12), `structuralValidation` fica `inspection_failed` — a UI não afirma que o certificado está válido.

Os certificados gerados nos testes automatizados (`src/testing/pkcs12-fixture.ts`, senhas como `senha-a1-teste` / `minha senha de teste`) são **fixtures dummy**. Não use material de teste em produção. Não há certificado A1 real nem senha de produção versionados no repositório.

## Focus NFe (emissão)

Salvar o perfil e o A1 neste aplicativo **ainda não** cadastra a empresa na Focus. Na primeira emissão (`Emitir NF-e` em Pedidos), o app:

- provisiona o emissor na Focus com o CNPJ e o certificado (`certificado_especifico=true`);
- guarda o **token de emissão** daquele CNPJ/ambiente em `focus_issuers` (separado do master token);
- emite a NF-e, trata webhook, XML/DANFE e agenda o envio ao marketplace.

Detalhes operacionais: [docs/focus-nfe.md](./focus-nfe.md).

## API

| Método e rota | Dados |
| --- | --- |
| `GET /api/configuracoes/fiscal` | Retorna o perfil do usuário autenticado ou `null`. Inclui metadados do certificado (presença, validade, CNPJ do subject quando disponível), sem bytes nem senha. |
| `PUT /api/configuracoes/fiscal` | Salva o perfil. Envie `X-Aevus-Session-Id`. Opcionalmente inclua `certificate: { pfxBase64, password }` para atualizar o A1. |

O CRT é derivado do regime no servidor. Respostas de certificado inválido usam códigos como `SENHA_INVALIDA`, `ARQUIVO_INVALIDO` e `CNPJ_DIVERGENTE` com mensagens em português.

## Reutilizar

- Schemas compartilhados: `@/schemas/fiscal-profile`
- Serviço: `getFiscalProfile` / `saveFiscalProfile` em `@/lib/fiscal-profile`
- Validação A1: `validatePkcs12A1` em `@/lib/certificate-a1`
- CNPJ: `normalizeCnpj` / `isValidCnpj` em `@/lib/cnpj`

# Produtos e simulador de taxas

Cadastre e edite o catálogo em **Produtos**. A listagem busca por nome ou SKU e filtra por estoque. O formulário de cadastro e edição valida os mesmos campos da API com React Hook Form, Zod e TanStack Query.

## Campos e persistência

- Preços entram em reais com até duas casas e são gravados em centavos.
- Peso usa gramas. Dimensões usam centímetros e devem ser preenchidas juntas.
- NCM, quando informado, precisa ter exatamente 8 dígitos.
- O SKU é único por vendedor. A API rejeita duplicatas com HTTP 409.
- Produtos ligados a pedidos históricos não podem ser excluídos (HTTP 409 `PRODUTO_COM_HISTORICO`).

## Simulador em tempo real

Ao lado do formulário, o painel recalcula comissão, taxa fixa, frete estimado, imposto configurado, valor líquido e margem enquanto você digita custo e preço. O cálculo reutiliza `@/services/pricing` no navegador. Não há tarifas ao vivo nesta etapa: use regras personalizadas ou os exemplos do seed.

Entradas do simulador:

- loja conectada (vazio se ainda não houver integração);
- tipo de anúncio, categoria opcional, logística e modo de frete;
- modo por preço de venda ou por margem desejada;
- regime MEI ou Simples Nacional com a alíquota das preferências gerais.

A procedência aparece como regra personalizada, exemplo ou cotação da API. Quando adapters existirem, envie `MarketplaceFeeQuote` com preço e contexto idênticos; cotações antigas não devem ser reaproveitadas após editar o preço.

## Regras de taxa

Em **Configurações**, ou pelo botão **Editar regras** no simulador, personalize o fallback por canal. Exemplos globais são somente leitura: use **Personalizar** para criar a cópia do vendedor. Excluir a regra personalizada volta a herdar o exemplo.

## API privada

| Método e rota | Uso |
| --- | --- |
| `GET /api/produtos?q=&stock=` | Lista do proprietário autenticado. `stock` aceita `all`, `in_stock` ou `out_of_stock`. |
| `POST /api/produtos` | Cria produto. Exige `x-aevus-session-id`. |
| `GET /api/produtos/{id}` | Lê um produto do proprietário. |
| `PUT /api/produtos/{id}` | Atualiza o produto. Exige identidade de sessão. |
| `DELETE /api/produtos/{id}` | Exclui se não houver histórico em pedidos. |

O formulário usa `productFormSchema` (valores em reais/strings) e envia o contrato persistido `productPersistSchema` (centavos, dimensões estruturadas). A sessão do cookie define o `ownerId`. Mutações exigem a origem de `APP_URL` e o cabeçalho de identidade. [Conta e preferências](conta-e-preferencias.md) · [Precificação](precificacao.md)

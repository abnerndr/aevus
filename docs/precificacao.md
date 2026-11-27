# Precificação e regras de taxa

A simulação trabalha por unidade. Configure a alíquota estimada e a margem mínima em **Configurações**. O cálculo aplica a alíquota configurada ao preço de venda, tanto para MEI quanto para Simples Nacional. Use o resultado como estimativa de precificação. A simulação não calcula o DAS.

## Configurar regras por canal

1. Em desenvolvimento, rode `npm run db:seed` para carregar os exemplos opcionais de Mercado Livre Clássico (`classic`) e Premium (`premium`), Shopee (`standard`) e TikTok Shop (`standard`). As taxas desses exemplos são ilustrativas.
2. No painel, abra **Configurações** ou o botão **Editar regras** no simulador de produtos. Exemplos aparecem com o selo Exemplo; use **Personalizar** para criar a cópia do vendedor.
3. Também é possível consultar `GET /api/regras-de-taxas`. Para filtrar um canal, envie `?channel=mercado_livre`, `?channel=shopee` ou `?channel=tiktok_shop`.
4. Para voltar a herdar o exemplo, exclua a regra personalizada daquele canal, tipo e categoria. Regras personalizadas de categoria e regras gerais podem coexistir. Uma regra geral tem `categoryId: null`.

Para cada canal e tipo de anúncio, o simulador usa primeiro a regra personalizada da categoria e, em seguida, a regra personalizada geral. Na ausência das duas, tenta o exemplo da categoria e depois o exemplo geral. Se não houver cotação aplicável nem regra, a simulação pede a configuração da taxa.

### API privada

| Método e rota | Resposta em `data` |
| --- | --- |
| `GET /api/regras-de-taxas` | Lista das regras próprias e dos exemplos visíveis, inclusive os exemplos com personalização. |
| `GET /api/regras-de-taxas/{id}` | Regra própria ou exemplo pelo UUID. |
| `POST /api/regras-de-taxas` | Regra própria criada, com HTTP 201. |
| `PUT /api/regras-de-taxas/{id}` | Regra própria atualizada. Envie todos os campos de edição. |
| `DELETE /api/regras-de-taxas/{id}` | `{ "id": "UUID da regra excluída" }`. |

O corpo de POST/PUT segue o schema Zod compartilhado `feeRuleInputSchema`. Um exemplo de payload usa 13% de comissão, R$ 6,00 de taxa fixa e R$ 10,00 de estimativa de frete.

```json
{
  "channel": "mercado_livre",
  "listingType": "classic",
  "categoryId": null,
  "commissionBps": 1300,
  "fixedFeeCents": 600,
  "shippingEstimateCents": 1000
}
```

O objeto de leitura acrescenta `id`, `source` (`custom` ou `example`) e `exampleLabel` (nulo para regras próprias). A sessão do cookie identifica o proprietário. Mutações exigem a origem de `APP_URL` e `x-aevus-session-id`, o UUID público retornado no GET autenticado. Em páginas privadas, vincule também a chave de cache a esse UUID e envie o cabeçalho nas leituras. [Conta e preferências](conta-e-preferencias.md)

A API devolve 400 para entradas inválidas, 401 sem sessão, 403 para uma origem de escrita divergente e 404 para uma regra indisponível na operação. Um exemplo está disponível para leitura e retorna 404 se for alvo de edição ou exclusão. Uma chave de regra própria duplicada ou uma sessão alterada retorna 409 com código específico. Uma escrita sem o cabeçalho de sessão retorna 428.

## Consumir a simulação

Importe `findFeeRule`, `calculatePricing` e `suggestPrice` de `@/services/pricing` em componentes e rotas. Valide as entradas com os schemas de `@/schemas/pricing`. As funções são puras e podem rodar no navegador.

- Valores monetários usam centavos inteiros e alíquotas usam pontos-base. Comissão e imposto arredondam separadamente para o centavo mais próximo, com meio centavo arredondado para cima.
- `marketplaceFeeCents` é o total de comissão e taxa fixa. `proceedsCents` desconta taxas, estimativa de frete e imposto do preço. `netProfitCents` também desconta o custo unitário.
- `marginBps` arredonda a margem líquida para exibição. `belowMinimumMargin` usa a razão antes de arredondar. Uma venda de valor zero tem margem e alerta nulos.
- `suggestPrice` busca o menor preço positivo em centavos que satisfaz a margem no modelo configurado. Se as taxas e a meta somarem 100% ou mais, ou se a meta não puder ser atendida dentro do limite de preço, a função retorna `PRECO_SUGERIDO_INVIAVEL`.
- `marketplaceFeeSource` e `shippingSource` identificam a origem de cada valor. Use `exampleLabel` nos valores ilustrativos. Resultados `ok: false` trazem um código e uma mensagem em português.

### Cotações de marketplaces

Um adaptador entrega `MarketplaceFeeQuote` com o preço em centavos, o contexto exato e o valor total da taxa do marketplace. Se a API informar a taxa fixa dentro desse total, envie-a separadamente apenas para exibir a composição. Envie o percentual de comissão e o frete somente quando a API os informar. Componentes desconhecidos de taxa ficam nulos. Na ausência de frete na cotação, a função usa a regra configurada ou pede a estimativa.

A cotação é aplicada quando preço, canal, tipo de anúncio, categoria e demais campos de contexto coincidem. O contexto também aceita loja, peso, dimensões, tipo de logística e modo de envio. Ao editar o preço ou esses dados, consulte a API novamente. Para o preço sugerido, solicite uma cotação específica para esse novo preço antes de tratar seu detalhamento como cotado.

A partir de T07, use `quoteMarketplaceFees` em `@/integrations/fee-quote-seam` quando a loja estiver conectada e o adapter do canal estiver disponível (T08–T10). Em falha ou adapter indisponível, mantenha o fallback das regras configuradas. Detalhes em [Integrações](integracoes.md).

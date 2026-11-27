# Shopee

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

## Pré-requisitos

- Conta vendedor Shopee Brasil.
- Parceiro Open Platform com `partner_id` e `partner_key` no servidor.
- Domínio de callback autorizado no console Shopee.

## Permissões

- Autorização de vendedor (`auth_type=seller`).
- Produto e estoque (incluindo `seller_stock`).
- Pedidos (`order_sn` e `invoice_data`).
- Upload de NF-e (`file_type=4`) após propagação SERPRO.

## Passos

1. **Configure o parceiro** — registre o redirect e o ambiente; credenciais só no servidor.
2. **Inicie Conectar Loja** — autorização oficial com `state`; callback devolve `code` e `shop_id`.
3. **Persista a loja** — tokens criptografados na mesma tabela; `shop_id` em `externalShopId`.
4. **Valide com Testar Conexão** — confirme antes de publicar ou importar pedidos.

O adapter concreto entra na T09. Até lá, conectar/testar retornam indisponibilidade acionável.

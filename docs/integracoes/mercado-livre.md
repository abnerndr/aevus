# Mercado Livre

Guia compartilhado com o modal **Guia passo a passo** em `/integracoes`.

## Pré-requisitos

- Conta vendedor ativa no Mercado Livre Brasil (MLB).
- Aplicativo no portal de desenvolvedores com redirect URI idêntico ao configurado no Aevus.
- Acesso ao painel do vendedor para concluir o OAuth.

## Permissões

- Leitura e escrita de anúncios e estoque.
- Leitura de pedidos e envios (incluindo identificadores de shipment).
- Envio de XML de NF-e para shipments com `invoice_pending`.
- Consulta de preços/comissões do anúncio.

## Passos

1. **Prepare o aplicativo** — confirme redirect URI e permissões; client id/secret ficam só no servidor.
2. **Inicie Conectar Loja** — o OAuth usa `state` de uso único vinculado à sessão.
3. **Conclua a autorização** — o Aevus troca o código, criptografa tokens e marca a loja como conectada; refresh tokens rotacionados são persistidos atomicamente.
4. **Teste a conexão** — use **Testar Conexão**; erros aparecem em português nos logs.

O adapter concreto entra na T08. Até lá, conectar/testar retornam indisponibilidade acionável.

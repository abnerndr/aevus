import type { MarketplaceChannel } from "./types";

export type ChannelGuideStep = {
  title: string;
  detail: string;
};

export type ChannelGuide = {
  channel: MarketplaceChannel;
  title: string;
  summary: string;
  prerequisites: string[];
  permissions: string[];
  steps: ChannelGuideStep[];
  docsPath: string;
};

export const channelGuides: Record<MarketplaceChannel, ChannelGuide> = {
  mercado_livre: {
    channel: "mercado_livre",
    title: "Mercado Livre",
    summary:
      "Autorize o aplicativo Aevus na sua conta vendedor para sincronizar anúncios, estoque, pedidos e notas fiscais.",
    prerequisites: [
      "Conta vendedor ativa no Mercado Livre Brasil (MLB).",
      "Aplicativo criado no portal de desenvolvedores com redirect URI exatamente igual ao configurado no Aevus.",
      "Acesso ao painel do vendedor para concluir a autorização OAuth.",
    ],
    permissions: [
      "Leitura e escrita de anúncios e estoque.",
      "Leitura de pedidos e envios (incluindo identificadores de shipment).",
      "Envio de XML de NF-e para shipments com invoice_pending.",
      "Consulta de preços/comissões do anúncio.",
    ],
    steps: [
      {
        title: "Prepare o aplicativo",
        detail:
          "No portal de desenvolvedores do Mercado Livre, confirme o redirect URI e as permissões acima. Guarde o client id/secret apenas no servidor.",
      },
      {
        title: "Inicie Conectar Loja",
        detail:
          "No card Mercado Livre, use Conectar Loja. O fluxo OAuth abrirá a autorização oficial com state de uso único vinculado à sua sessão.",
      },
      {
        title: "Conclua a autorização",
        detail:
          "Após autorizar, o Aevus troca o código por tokens, criptografa as credenciais e marca a loja como conectada. Tokens de refresh são rotacionados e persistidos de forma atômica.",
      },
      {
        title: "Teste a conexão",
        detail:
          "Use Testar Conexão para validar o token sem marcar sucesso falso. Em caso de erro, leia a mensagem em português e o log da sincronização.",
      },
    ],
    docsPath: "/docs/integracoes/mercado-livre.md",
  },
  shopee: {
    channel: "shopee",
    title: "Shopee",
    summary:
      "Conecte a loja Shopee Brasil para publicar itens, sincronizar estoque, importar pedidos e enviar NF-e.",
    prerequisites: [
      "Conta vendedor Shopee Brasil.",
      "Parceiro Open Platform com partner_id e partner_key configurados no servidor.",
      "Domínio de callback autorizado no console Shopee.",
    ],
    permissions: [
      "Autorização de vendedor (auth_type=seller).",
      "Produto e estoque (incluindo seller_stock).",
      "Pedidos (order_sn e invoice_data).",
      "Upload de NF-e (file_type=4) após propagação SERPRO.",
    ],
    steps: [
      {
        title: "Configure o parceiro",
        detail:
          "No Open Platform Shopee Brasil, registre o redirect e confirme o ambiente (produção ou sandbox). Credenciais ficam só no servidor.",
      },
      {
        title: "Inicie Conectar Loja",
        detail:
          "O Aevus abre a autorização oficial com state. O callback devolve code e shop_id; o token é trocado com assinatura pública.",
      },
      {
        title: "Persista a loja",
        detail:
          "Access e refresh tokens são criptografados na mesma tabela de credenciais. shop_id fica em externalShopId; dados extras sensíveis usam extras criptografados.",
      },
      {
        title: "Valide com Testar Conexão",
        detail:
          "Antes de publicar ou importar pedidos, teste a conexão. Erros aparecem em português com próximos passos.",
      },
    ],
    docsPath: "/docs/integracoes/shopee.md",
  },
  tiktok_shop: {
    channel: "tiktok_shop",
    title: "TikTok Shop",
    summary:
      "Autorize o serviço vendedor TikTok Shop para produtos, estoque, pedidos e upload de NF-e no Brasil.",
    prerequisites: [
      "Loja TikTok Shop Brasil ativa.",
      "Aplicativo/serviço SELLER no Partner Center (não use fluxo de creator).",
      "app_key e app_secret apenas no servidor, com redirect autorizado.",
    ],
    permissions: [
      "seller.product.write e leitura de categorias/atributos.",
      "Atualização de inventário por warehouse (modo incremental).",
      "seller.order.info para listagem e detalhe de pedidos.",
      "seller.fulfillment.basic para upload de invoice XML com shop_cipher.",
    ],
    steps: [
      {
        title: "Confirme o serviço SELLER",
        detail:
          "No Partner Center, use a autorização de vendedor (service_id). O callback devolve code; a troca usa auth.tiktok-shops.com.",
      },
      {
        title: "Preserve o shop_cipher",
        detail:
          "Após conectar, o shop_cipher e demais extras vão criptografados junto das credenciais da loja — sem tabela duplicada por canal.",
      },
      {
        title: "Assinatura das chamadas",
        detail:
          "As APIs exigem HMAC-SHA256, timestamp em segundos e x-tts-access-token. O adapter concreto (T10) implementa a assinatura oficial.",
      },
      {
        title: "Teste antes de operar",
        detail:
          "Use Testar Conexão. Enquanto o adapter não estiver liberado, o painel mostra indisponibilidade acionável — nunca sucesso simulado.",
      },
    ],
    docsPath: "/docs/integracoes/tiktok-shop.md",
  },
};

export function getChannelGuide(channel: MarketplaceChannel): ChannelGuide {
  return channelGuides[channel];
}

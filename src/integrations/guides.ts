import type { MarketplaceChannel } from "./types";

export type ChannelGuideStep = {
  title: string;
  detail: string;
};

export type ChannelOfficialLink = {
  label: string;
  url: string;
};

export type ChannelGuide = {
  channel: MarketplaceChannel;
  title: string;
  summary: string;
  /** Pré-requisitos do vendedor (conta da loja), não do operador da plataforma. */
  prerequisites: string[];
  permissions: string[];
  /** Passos no painel para vincular a loja via OAuth. */
  steps: ChannelGuideStep[];
  officialLinks: ChannelOfficialLink[];
  docsPath: string;
};

/**
 * Guias voltados ao vendedor multi-tenant.
 * Credenciais do aplicativo (APP_ID, partner_key, etc.) são da plataforma e
 * ficam só no ambiente do servidor — nunca por loja/tenant.
 */
export const channelGuides: Record<MarketplaceChannel, ChannelGuide> = {
  mercado_livre: {
    channel: "mercado_livre",
    title: "Mercado Livre",
    summary:
      "Autorize a conta vendedor Mercado Livre Brasil no Aevus. Tokens da loja ficam criptografados no banco; o aplicativo OAuth é único da plataforma.",
    prerequisites: [
      "Conta vendedor ativa no Mercado Livre Brasil (MLB).",
      "Acesso para autorizar aplicativos na conta vendedor.",
      "Operador da plataforma já configurou o app Aevus (redirect e webhook) — você não precisa criar app nem colar secrets.",
    ],
    permissions: [
      "Leitura e escrita de anúncios e estoque.",
      "Leitura de pedidos e envios (incluindo identificadores de shipment).",
      "Envio de XML de NF-e para shipments com invoice_pending (produção).",
      "Consulta de preços/comissões do anúncio (listing_prices).",
    ],
    steps: [
      {
        title: "Confirme a conta vendedor",
        detail:
          "Entre no Mercado Livre com a conta da loja que deseja vincular (MLB). Não use conta comprador.",
      },
      {
        title: "Abra o guia e os links oficiais",
        detail:
          "Revise permissões e o portal de desenvolvedores apenas se precisar entender o que o Aevus solicita. O app já é o da plataforma.",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card Mercado Livre, clique em Conectar Loja. O Aevus abre o OAuth oficial com state de uso único e redireciona de volta ao painel.",
      },
      {
        title: "Autorize e teste",
        detail:
          "Conceda as permissões na tela do Mercado Livre. Ao voltar, a loja fica Conectada com tokens criptografados. Use Testar Conexão e, em seguida, publique o primeiro anúncio em Editar produto.",
      },
    ],
    officialLinks: [
      {
        label: "Mercado Livre Developers / Partners",
        url: "https://partners.mercadolivre.com.br/",
      },
      {
        label: "Documentação de autenticação (OAuth)",
        url: "https://developers.mercadolivre.com.br/pt_br/autenticacao-e-autorizacao",
      },
      {
        label: "Notificações (webhooks)",
        url: "https://developers.mercadolivre.com.br/pt_br/notificacoes",
      },
    ],
    docsPath: "/docs/integracoes/mercado-livre.md",
  },
  shopee: {
    channel: "shopee",
    title: "Shopee",
    summary:
      "Vincule a loja Shopee Brasil ao Aevus em um clique. Credenciais partner são da plataforma; tokens e shop_id da sua loja ficam criptografados por conta.",
    prerequisites: [
      "Conta vendedor Shopee Brasil com CNPJ e Inscrição Estadual ativos.",
      "Permissão para autorizar o app Aevus na loja.",
      "Operador da plataforma já cadastrou o partner app e o callback — você não configura partner_id/partner_key.",
    ],
    permissions: [
      "Autorização de vendedor (auth_type=seller).",
      "Produto e estoque (incluindo seller_stock e location_id).",
      "Pedidos (order_sn, descontos, frete do comprador e invoice_data).",
      "Upload de NF-e multipart (file_type=4) após propagação SERPRO.",
    ],
    steps: [
      {
        title: "Confirme CNPJ/IE na Shopee",
        detail:
          "A loja precisa estar apta a vender no Brasil com CNPJ e Inscrição Estadual válidos.",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card Shopee, use Conectar Loja. O fluxo ecoa o state; o callback devolve code + shop_id.",
      },
      {
        title: "Autorize no Open Platform",
        detail:
          "Na tela oficial da Shopee, autorize o aplicativo da plataforma Aevus para a sua loja.",
      },
      {
        title: "Teste, publique e importe",
        detail:
          "Use Testar Conexão, publique em Editar produto e Importar pedidos no card da loja quando precisar sincronizar o histórico recente.",
      },
    ],
    officialLinks: [
      {
        label: "Shopee Open Platform",
        url: "https://open.shopee.com/",
      },
      {
        label: "Autorização do vendedor (Brasil)",
        url: "https://open.shopee.com/developer-guide/20",
      },
      {
        label: "Portal de autorização (produção BR)",
        url: "https://open.shopee.com.br/auth",
      },
    ],
    docsPath: "/docs/integracoes/shopee.md",
  },
  tiktok_shop: {
    channel: "tiktok_shop",
    title: "TikTok Shop",
    summary:
      "Autorize o serviço vendedor TikTok Shop da plataforma. shop_cipher e tokens da loja ficam no banco criptografados por tenant.",
    prerequisites: [
      "Loja TikTok Shop Brasil ativa.",
      "Acesso de administrador/vendedor para autorizar o serviço SELLER.",
      "Operador da plataforma já configurou app_key, app_secret e service_id — você só autoriza a loja.",
    ],
    permissions: [
      "seller.product.write e leitura de categorias/atributos (category_version v1 BR).",
      "Atualização de inventário por warehouse (INCREMENTAL; nunca FBT).",
      "seller.order.info para listagem e detalhe de pedidos.",
      "seller.fulfillment.basic para upload de invoice XML (package_id + Base64).",
    ],
    steps: [
      {
        title: "Confirme a loja TikTok Shop BR",
        detail:
          "Use a conta da loja Brasil que deseja sincronizar (não fluxo de creator).",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card TikTok Shop, clique em Conectar Loja. A autorização usa o service_id da plataforma e state de uso único.",
      },
      {
        title: "Autorize no Partner Center",
        detail:
          "Na tela oficial, conceda acesso ao serviço Aevus. O callback troca o code, obtém shop_cipher e persiste tokens criptografados.",
      },
      {
        title: "Teste, publique e importe",
        detail:
          "Use Testar Conexão, publique em Editar produto e Importar pedidos no card quando precisar puxar pedidos recentes.",
      },
    ],
    officialLinks: [
      {
        label: "TikTok Shop Partner Center",
        url: "https://partner.tiktokshop.com/",
      },
      {
        label: "Documentação Open API",
        url: "https://partner.tiktokshop.com/docv2/page/64f199ce296ef602e890ec79",
      },
      {
        label: "Autorização do vendedor",
        url: "https://partner.tiktokshop.com/docv2/page/650aa339f1933e02b46e2b9a",
      },
    ],
    docsPath: "/docs/integracoes/tiktok-shop.md",
  },
};

export function getChannelGuide(channel: MarketplaceChannel): ChannelGuide {
  return channelGuides[channel];
}

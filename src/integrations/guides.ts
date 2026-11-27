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
      "Aplicativo criado no portal de desenvolvedores com APP_ID e CLIENT_SECRET no servidor (ML_APP_ID / ML_CLIENT_SECRET).",
      "Redirect URI exatamente igual a {APP_URL}/api/integracoes/mercado_livre/callback.",
      "Webhook orders_v2 em {APP_URL}/api/webhooks/mercado-livre (homologação ao vivo).",
    ],
    permissions: [
      "Leitura e escrita de anúncios e estoque.",
      "Leitura de pedidos e envios (incluindo identificadores de shipment).",
      "Envio de XML de NF-e para shipments com invoice_pending (produção; não use XML de homologação Focus).",
      "Consulta de preços/comissões do anúncio (listing_prices).",
    ],
    steps: [
      {
        title: "Crie o app e copie as credenciais",
        detail:
          "No portal de desenvolvedores, registre o app, copie APP_ID e CLIENT_SECRET para o servidor e configure o redirect URI idêntico ao callback do Aevus.",
      },
      {
        title: "Configure notificações",
        detail:
          "Aponte o webhook para /api/webhooks/mercado-livre com o tópico orders_v2. Em testes locais usamos mocks; a homologação ao vivo exige URL pública HTTPS.",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card Mercado Livre, use Conectar Loja. O OAuth abre a autorização oficial com state de uso único (usuário, sessão, canal e expiração).",
      },
      {
        title: "Conclua e teste",
        detail:
          "Após autorizar, os tokens são criptografados e a loja fica Conectada. Use Testar Conexão; depois publique o primeiro anúncio em Editar produto.",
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
      "CNPJ e Inscrição Estadual ativos no Brasil (conta vendedor Shopee BR).",
      "App criado na Shopee Open Platform com partner_id e partner_key no servidor (SHOPEE_PARTNER_ID / SHOPEE_PARTNER_KEY).",
      "Redirect URI exatamente igual a {APP_URL}/api/integracoes/shopee/callback (domínio autorizado no console).",
      "Defina SHOPEE_SANDBOX=true apenas para o ambiente de testes; produção usa open.shopee.com.br/auth.",
    ],
    permissions: [
      "Autorização de vendedor (auth_type=seller).",
      "Produto e estoque (incluindo seller_stock e location_id).",
      "Pedidos (order_sn, descontos, frete do comprador e invoice_data).",
      "Upload de NF-e multipart (file_type=4) após propagação SERPRO — atraso tratado na T13.",
    ],
    steps: [
      {
        title: "Reúna CNPJ/IE e crie o app",
        detail:
          "Com CNPJ e Inscrição Estadual, crie o app no Open Platform (sandbox ou produção). Copie partner_id e partner_key só para o servidor.",
      },
      {
        title: "Configure callback e ambiente",
        detail:
          "Autorize o domínio de callback. Produção: open.shopee.com.br/auth. Sandbox: open.sandbox.test-stable.shopee.com.br/auth com SHOPEE_SANDBOX=true.",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card Shopee, use Conectar Loja. O fluxo ecoa o state; o callback devolve code + shop_id; tokens (expire_in) são trocados com assinatura pública HMAC.",
      },
      {
        title: "Teste, publique e importe",
        detail:
          "Use Testar Conexão, publique em Editar produto (image_id via upload, KG/CM, condição NEW) e Importar pedidos no card da loja.",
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
      "TIKTOK_SHOP_APP_KEY, TIKTOK_SHOP_APP_SECRET e TIKTOK_SHOP_SERVICE_ID apenas no servidor.",
      "Redirect URI exatamente igual a {APP_URL}/api/integracoes/tiktok_shop/callback.",
    ],
    permissions: [
      "seller.product.write e leitura de categorias/atributos (category_version v1 BR).",
      "Atualização de inventário por warehouse (INCREMENTAL; nunca FBT).",
      "seller.order.info para listagem e detalhe de pedidos.",
      "seller.fulfillment.basic para upload de invoice XML (package_id + Base64).",
    ],
    steps: [
      {
        title: "Crie o app SELLER e ative escopos",
        detail:
          "No Partner Center, cadastre o serviço vendedor, copie app_key/app_secret/service_id e ative os escopos de produto, estoque, pedidos e fulfillment.",
      },
      {
        title: "Configure o callback",
        detail:
          "Autorize o redirect exatamente como /api/integracoes/tiktok_shop/callback. A autorização usa service_id (não app_key de creator).",
      },
      {
        title: "Conectar Loja",
        detail:
          "No card TikTok Shop, use Conectar Loja. O callback devolve code; a troca usa grant_type=authorized_code e persiste shop_cipher nos extras criptografados.",
      },
      {
        title: "Teste, publique e importe",
        detail:
          "Use Testar Conexão, publique em Editar produto (URI de imagem, warehouse, idempotency_key) e Importar pedidos no card da loja.",
      },
    ],
    docsPath: "/docs/integracoes/tiktok-shop.md",
  },
};

export function getChannelGuide(channel: MarketplaceChannel): ChannelGuide {
  return channelGuides[channel];
}

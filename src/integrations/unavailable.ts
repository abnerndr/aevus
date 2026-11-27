import type {
  CalculateFeesResult,
  ConnectResult,
  FetchOrdersResult,
  MarketplaceAdapter,
  MarketplaceChannel,
  PublishProductResult,
  RefreshTokenResult,
  SyncStockResult,
  TestConnectionResult,
  UploadInvoiceResult,
} from "./types";

const channelLabels: Record<MarketplaceChannel, string> = {
  mercado_livre: "Mercado Livre",
  shopee: "Shopee",
  tiktok_shop: "TikTok Shop",
};

export function unavailableMessage(channel: MarketplaceChannel) {
  const label = channelLabels[channel];
  return `A conexão com ${label} ainda não está disponível nesta versão. Consulte o guia do canal e tente novamente quando a integração for liberada.`;
}

function unavailableResult(channel: MarketplaceChannel) {
  return {
    ok: false as const,
    code: "ADAPTER_INDISPONIVEL",
    message: unavailableMessage(channel),
  };
}

export function createUnavailableAdapter(channel: MarketplaceChannel): MarketplaceAdapter {
  const fail = () => unavailableResult(channel);

  return {
    channel,
    available: false,
    connect(): Promise<ConnectResult> {
      return Promise.resolve(fail());
    },
    refreshToken(): Promise<RefreshTokenResult> {
      return Promise.resolve(fail());
    },
    calculateFees(): Promise<CalculateFeesResult> {
      return Promise.resolve(fail());
    },
    publishProduct(): Promise<PublishProductResult> {
      return Promise.resolve(fail());
    },
    syncStock(): Promise<SyncStockResult> {
      return Promise.resolve(fail());
    },
    fetchOrders(): Promise<FetchOrdersResult> {
      return Promise.resolve(fail());
    },
    uploadInvoice(): Promise<UploadInvoiceResult> {
      return Promise.resolve(fail());
    },
    testConnection(): Promise<TestConnectionResult> {
      return Promise.resolve(fail());
    },
  };
}

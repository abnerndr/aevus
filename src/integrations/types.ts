import type { MarketplaceFeeQuote, PricingContext } from "@/schemas/pricing";

export type MarketplaceChannel = "mercado_livre" | "shopee" | "tiktok_shop";

export type AdapterFailure = {
  ok: false;
  code: string;
  message: string;
};

export type AdapterSuccess<T> = { ok: true } & T;

export type AdapterResult<T> = AdapterSuccess<T> | AdapterFailure;

/** OAuth connect / authorization exchange. */
export type ConnectInput = {
  authorizationCode: string;
  redirectUri: string;
  state: string;
  /** Provider shop/account hints when the callback already identified them. */
  externalShopId?: string;
};

export type ConnectResult = AdapterResult<{
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
  shopName: string;
  externalShopId: string;
  /** Non-token secrets/ids such as TikTok shop_cipher. */
  extras?: Record<string, string>;
}>;

export type RefreshTokenInput = {
  refreshToken: string;
  externalShopId?: string;
  extras?: Record<string, string>;
};

export type RefreshTokenResult = AdapterResult<{
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes?: string[];
  extras?: Record<string, string>;
}>;

export type CalculateFeesInput = {
  context: PricingContext;
  salePriceCents: number;
  accessToken: string;
  extras?: Record<string, string>;
};

export type CalculateFeesResult = AdapterResult<{
  quote: MarketplaceFeeQuote;
}>;

export type PublishProductInput = {
  accessToken: string;
  extras?: Record<string, string>;
  product: {
    sku: string;
    title: string;
    description?: string;
    salePriceCents: number;
    stock: number;
    images: string[];
    weightG?: number;
    dimensions?: { lengthCm: number; widthCm: number; heightCm: number };
    ncm?: string;
    categoryId?: string;
    listingType: string;
    attributes?: Record<string, unknown>;
    publicationMetadata?: Record<string, unknown>;
  };
};

export type PublishProductResult = AdapterResult<{
  externalItemId: string;
  publicationMetadata: Record<string, unknown>;
}>;

export type SyncStockInput = {
  accessToken: string;
  extras?: Record<string, string>;
  externalItemId: string;
  quantity: number;
  publicationMetadata?: Record<string, unknown>;
};

export type SyncStockResult = AdapterResult<{
  externalItemId: string;
  quantity: number;
}>;

export type NormalizedOrderLine = {
  externalLineId: string;
  externalItemId: string;
  externalVariationId?: string;
  title?: string;
  quantity: number;
  unitPriceCents: number;
};

/**
 * Buyer / recipient fields stay optional when the provider masks them.
 * Do not invent null placeholders for unknown tax or address data.
 */
export type NormalizedOrderParty = {
  name?: string;
  taxId?: string;
  email?: string;
  phone?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  /** Optional address lines when the channel provides them — never invent. */
  street?: string;
  number?: string;
  neighborhood?: string;
  complement?: string;
  municipalityCode?: string;
};

/**
 * Provider metadata must travel with the order for T11/T13.
 * Known keys: ML shipmentIds; Shopee orderSn/invoiceData; TikTok shopCipher/packageIds/orderIds.
 * Extra provider keys may appear; consumers must not drop unknown entries when persisting.
 */
export type NormalizedOrder = {
  externalOrderId: string;
  channel: MarketplaceChannel;
  /** Original provider status string — do not normalize away. */
  providerStatus: string;
  providerCreatedAt: string;
  providerUpdatedAt?: string;
  buyer?: NormalizedOrderParty;
  recipient?: NormalizedOrderParty;
  lines: NormalizedOrderLine[];
  totalAmountCents: number;
  discountCents?: number;
  freightCents?: number;
  marketplaceFeeCents?: number;
  currency?: string;
  metadata: Record<string, unknown>;
};

export type FetchOrdersInput = {
  accessToken: string;
  extras?: Record<string, string>;
  pageSize?: number;
  pageToken?: string;
  createdFrom?: string;
  createdTo?: string;
  updatedFrom?: string;
  updatedTo?: string;
};

export type FetchOrdersResult = AdapterResult<{
  orders: NormalizedOrder[];
  nextPageToken?: string;
}>;

export type UploadInvoiceInput = {
  accessToken: string;
  extras?: Record<string, string>;
  /** Authorized NF-e XML (nfeProc). */
  xml: string;
  /** ML shipment id, Shopee order_sn, or TikTok package/order targeting. */
  target: {
    shipmentId?: string;
    orderSn?: string;
    packageId?: string;
    orderIds?: string[];
  };
  metadata?: Record<string, unknown>;
};

export type UploadInvoiceResult = AdapterResult<{
  accepted: boolean;
  providerReference?: string;
  errors?: string[];
}>;

export type TestConnectionInput = {
  accessToken: string;
  extras?: Record<string, string>;
  externalShopId?: string;
};

export type TestConnectionResult = AdapterResult<{
  shopName?: string;
  externalShopId?: string;
}>;

export type MarketplaceAdapter = {
  readonly channel: MarketplaceChannel;
  /** False until the concrete provider adapter is implemented (T08–T10). */
  readonly available: boolean;
  connect(input: ConnectInput): Promise<ConnectResult>;
  refreshToken(input: RefreshTokenInput): Promise<RefreshTokenResult>;
  calculateFees(input: CalculateFeesInput): Promise<CalculateFeesResult>;
  publishProduct(input: PublishProductInput): Promise<PublishProductResult>;
  syncStock(input: SyncStockInput): Promise<SyncStockResult>;
  fetchOrders(input: FetchOrdersInput): Promise<FetchOrdersResult>;
  uploadInvoice(input: UploadInvoiceInput): Promise<UploadInvoiceResult>;
  testConnection(input: TestConnectionInput): Promise<TestConnectionResult>;
};

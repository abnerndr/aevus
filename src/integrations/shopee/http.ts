export type ShopeeHttpRequest = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams | ArrayBuffer | FormData;
};

export type ShopeeHttpResponse = {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
};

export type ShopeeHttpTransport = (request: ShopeeHttpRequest) => Promise<ShopeeHttpResponse>;

export const defaultShopeeTransport: ShopeeHttpTransport = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body as BodyInit | undefined,
  });
  return {
    status: response.status,
    headers: response.headers,
    text: () => response.text(),
    json: () => response.json(),
  };
};

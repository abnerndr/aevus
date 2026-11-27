export type MlHttpRequest = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: string | URLSearchParams | ArrayBuffer;
};

export type MlHttpResponse = {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
};

export type MlHttpTransport = (request: MlHttpRequest) => Promise<MlHttpResponse>;

export const defaultMlTransport: MlHttpTransport = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
  });
  return {
    status: response.status,
    headers: response.headers,
    text: () => response.text(),
    json: () => response.json(),
  };
};

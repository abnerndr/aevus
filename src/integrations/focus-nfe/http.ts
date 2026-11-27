export type FocusHttpRequest = {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: string;
  /** When false, do not follow redirects (downloads). Default true. */
  redirect?: "follow" | "manual" | "error";
};

export type FocusHttpResponse = {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer | Buffer>;
  json(): Promise<unknown>;
};

export type FocusHttpTransport = (request: FocusHttpRequest) => Promise<FocusHttpResponse>;

export const defaultFocusTransport: FocusHttpTransport = async (request) => {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body,
    redirect: request.redirect ?? "follow",
  });
  return {
    status: response.status,
    headers: response.headers,
    text: () => response.text(),
    arrayBuffer: () => response.arrayBuffer(),
    json: () => response.json(),
  };
};

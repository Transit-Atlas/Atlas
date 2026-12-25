/** Reads one of Atlas's published files by its public address, as fetch does. */
export type ReadData = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

export type ApiRequest = {
  url?: string;
  headers: Headers | Record<string, string | string[] | undefined>;
  /** CIV-7253: set where the host holds the data bucket itself (the Cloudflare Worker); fetch otherwise. */
  readData?: ReadData;
};

/** Read a request header from either Fetch's Headers or Vercel's Node headers. */
export function requestHeader(
  req: ApiRequest,
  name: string,
): string | null {
  const headers = req.headers;
  if (typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name);
  }
  const value = (headers as Record<string, string | string[] | undefined>)[name.toLowerCase()];
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

/** The request's URL (path and query) as a URL object; the host is a placeholder, since a function sees only the path. */
export function requestUrl(req: Pick<ApiRequest, 'url'>): URL {
  return new URL(req.url ?? '/', 'https://atlas.invalid');
}

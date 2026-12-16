/** CIV-6079: the local API is for pages and scripts on this Mac only. It listens on this address, never on the network. */
export const LOCAL_API_HOST = '127.0.0.1';

const LOCAL_NAME = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function isLocalOrigin(origin: string): boolean {
  const m = /^https?:\/\/(.+)$/i.exec(origin);
  return !!m && LOCAL_NAME.test(m[1]);
}

/**
 * Whether a request comes from this Mac's own pages or scripts. A page elsewhere names its origin or is marked cross-site by
 * the browser; a name pointed at this Mac shows in Host. Scripts and a page's own reads send no Origin, which is fine for
 * a read; a change needs one (mcp-testers.ts `change`).
 */
export function isLocalRequest(headers: Pick<Headers, 'get'>): boolean {
  const origin = headers.get('origin'), host = headers.get('host');
  return (origin == null || isLocalOrigin(origin)) && (host == null || LOCAL_NAME.test(host)) && headers.get('sec-fetch-site') !== 'cross-site';
}

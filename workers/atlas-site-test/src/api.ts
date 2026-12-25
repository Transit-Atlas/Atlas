/**
 * CIV-6008: the site's functions (api/*.ts) answered by the Cloudflare Worker, through the same handlers Vercel runs, so
 * there is one copy of each. A handler takes Vercel's Node-style request and response; this passes it a Fetch request
 * and collects what it writes. Vercel's location headers come from Cloudflare's own request data instead.
 */
import type { ApiRequest, ReadData } from '../../../shared/request';
import type { ApiResponse } from '../../../shared/http';
import { API_HANDLERS } from './handlers.js';

/** The request's headers plus the x-vercel-ip-* ones the handlers read, from Cloudflare's request data. */
export function withVercelGeo(headers: Headers, cf: IncomingRequestCfProperties | undefined): Headers {
  const out = new Headers(headers);
  const set = (name: string, value: unknown) => { if (value != null && value !== '' && !out.has(name)) out.set(name, String(value)); };
  set('x-vercel-ip-country', cf?.country);
  set('x-vercel-ip-latitude', cf?.latitude);
  set('x-vercel-ip-longitude', cf?.longitude);
  // Vercel sends the city URL-encoded; geo passes it on as it comes, so send it the same way.
  set('x-vercel-ip-city', cf?.city ? encodeURIComponent(String(cf.city)) : null);
  return out;
}

/** Runs a handler for `pathWithQuery` and returns what it wrote, or null when no function answers that path. */
export async function runApi(pathWithQuery: string, request: Request, readData?: ReadData): Promise<Response | null> {
  const path = pathWithQuery.split('?')[0];
  const handler = API_HANDLERS[path];
  if (!handler) return null;
  let status = 200;
  const headers = new Headers();
  let body: string | Uint8Array | undefined;
  const res: ApiResponse = {
    get statusCode() { return status; },
    set statusCode(v: number) { status = v; },
    setHeader: (name, value) => headers.set(name, value),
    end: b => { body = b; },
  };
  await handler({ url: pathWithQuery, headers: withVercelGeo(request.headers, request.cf as IncomingRequestCfProperties | undefined), readData }, res);
  return new Response(request.method === 'HEAD' || body === undefined ? null : body, { status, headers });
}

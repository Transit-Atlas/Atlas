import { requestHeader, requestUrl } from '../shared/request.js';
import { jsonResponse, type ApiResponse } from '../shared/http.js';
import type { ApiRequest } from '../shared/request.js';
import { privacyRegionResponse } from '../shared/privacyRegionResponse.js';

/**
 * Approximate (city-level) location fallback for when the browser's own
 * navigator.geolocation fails -- e.g. Wi-Fi-based positioning has nothing to
 * triangulate from (Ethernet-only, Wi-Fi off), which fails identically for
 * every site/app on the machine, not just Atlas. Vercel injects these
 * headers on every request from its edge network, so this needs no external
 * geolocation service or API key.
 */
/** The visitor's own browser may keep its approximate location an hour (CIV-977): repeat lookups skip the function. Never a shared cache. */
const GEO_CACHE_HEADERS = { 'Cache-Control': 'private, max-age=3600' };

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const url = requestUrl(req);
  if (url.searchParams.get('mode') === 'privacy-region') {
    const headers: Record<string, string> = {};
    for (const name of ['x-vercel-ip-country', 'cf-ipcountry']) {
      const value = requestHeader(req, name);
      if (value) headers[name] = value;
    }
    const response = privacyRegionResponse(new Request(url, { headers }));
    res.statusCode = response.status;
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.end(await response.text());
    return;
  }

  const lat = requestHeader(req, 'x-vercel-ip-latitude');
  const lon = requestHeader(req, 'x-vercel-ip-longitude');
  if (!lat || !lon) {
    return jsonResponse(res, { error: 'No approximate location available' }, 404);
  }
  return jsonResponse(res, {
    latitude: Number(lat),
    longitude: Number(lon),
    city: requestHeader(req, 'x-vercel-ip-city'),
    approximate: true,
  }, 200, GEO_CACHE_HEADERS);
}

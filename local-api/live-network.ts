/**
 * CIV-6170: GET /api/live-network?agency=ttc, and &band=midday: the small files Studio Live's network page opens in place of
 * every route's own (shared/liveNetworkFile.ts): the lines, or with a band one part of the day's figures. The daily build
 * writes them; a build from before them answers noData, and the page reads the routes' files as before.
 */
import { liveFiles } from './liveFiles.js';
import { LIVE_NETWORK_BANDS, liveNetworkBandFileName, liveNetworkLinesFileName } from '../shared/liveNetworkFile.js';

const json = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/json', 'cache-control': status === 200 ? 'public, max-age=0, s-maxage=300' : 'no-store' } });

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const slug = params.get('agency')?.trim().toLowerCase() ?? '';
  const asked = params.get('band');
  const band = asked == null ? null : LIVE_NETWORK_BANDS.find(b => b === asked);
  if (!/^[a-z0-9-]+$/.test(slug) || band === undefined) return json(JSON.stringify({ error: 'unknown agency or band' }), 404);
  try {
    // Only a listed name is read (liveFiles), so a request never reaches a key of its own making.
    const text = await liveFiles().read(band == null ? liveNetworkLinesFileName(slug) : liveNetworkBandFileName(slug, band));
    return json(text ?? JSON.stringify({ noData: true }));
  } catch {
    return json(JSON.stringify({ error: 'archive unavailable' }), 503);
  }
}

export default { fetch: handler };

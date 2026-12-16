/**
 * Local proof of concept: serves precomputed "where vehicles lose time"
 * stats (scripts/live/live-segment-delay.ts) for a live route. Data lives on
 * the cloud's published files, or LIVE_SEGMENTS_DIR when set (local-api/liveFiles.ts, CIV-2186).
 */
import { liveFiles } from './liveFiles.js';
import { listedSegmentsFile } from './liveSegmentsFile.js';
import { routeNames } from './routeNames.js';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const agency = params.get('agency')?.trim();
  const route = params.get('route')?.trim();
  if (!agency || !route) return json({ error: 'agency and route are required' }, 400);
  // Whitelist: a route whose analysis file is in the listing (CIV-1828: Studio's agencies; CIV-6170: no hand-kept
  // route list decides this either, so every analysed route's file answers). Only listed names reach the filesystem.
  const files = liveFiles();
  const file = await listedSegmentsFile(files, agency, route, () => routeNames(agency.toLowerCase()));
  if (!file) return json({ noData: true });
  try {
    const raw = await files.read(file);
    if (raw == null) return json({ noData: true });
    // ?fields=segments: only what the time-loss views read (Studio's Live page loads every route of an agency at once).
    if (params.get('fields') === 'segments') {
      const d = JSON.parse(raw) as Record<string, unknown>;
      return json({ agency: d.agency, route: d.route, generatedAt: d.generatedAt, dates: d.dates, directionLabels: d.directionLabels, observations: d.observations, segments: d.segments, recent: d.recent });
    }
    return new Response(raw, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch {
    return json({ noData: true });
  }
}

export default { fetch: handler };

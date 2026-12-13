/**
 * Local only (CIV-4074): one Live route's Speed file (`<slug>-<route>-speed.json`, shared/liveSpeed.ts SpeedFile), which
 * Studio's cloud Live run writes beside the route analysis (CIV-4072). Studio's Speed map reads it. Never served by the
 * public cloud reader (workers/atlas-live-read): Speed figures are Studio's, and Spokane's stay private (CIV-4071).
 */
import { liveFiles } from './liveFiles.js';
import { liveFollowsRoute } from '../shared/livePollingConfig.js';
import { speedFileName } from '../shared/liveSpeed.js';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function handler(req: Request): Promise<Response> {
  const params = new URL(req.url, 'http://localhost').searchParams;
  const slug = params.get('agency')?.trim().toLowerCase();
  const route = params.get('route')?.trim();
  // Whitelist: only a route Live follows maps to a file name, so no other path input reaches the files (as live-gaps.ts).
  if (!slug || !route || !liveFollowsRoute(slug, route)) return json({ status: 'unknown_route' }, 404);
  try {
    const raw = await liveFiles().read(speedFileName(slug, route));
    if (raw == null) return json({ status: 'no_analysis' });
    return json({ status: 'ready', file: JSON.parse(raw) });
  } catch {
    return json({ status: 'no_analysis' });
  }
}

export default { fetch: handler };

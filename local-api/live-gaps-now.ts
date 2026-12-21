/**
 * CIV-5476 phase 2: every Live route's gaps between vehicles right now, for one agency, in one answer (shared/liveGapsNow.ts),
 * so Studio Live's network view colours each route by its measured spacing without loading every route's files in the
 * browser. Served by the cloud reader (workers/atlas-live-read) like the route card's own reads. The snapshots are read once
 * for the agency, over route_now's window (NOW_WINDOW_MIN), through route_now's read-only reader; each route's analysis is
 * the file the card reads. Cached 30 s (in the isolate, and at the edge by its header).
 */
import { liveFiles } from './liveFiles.js';
import { nowSource, nowSec } from '../mcp/liveNowData.js';
import { NOW_WINDOW_MIN } from '../shared/liveNow.js';
import { liveRouteIdNames } from '../shared/livePollingConfig.js';
import { liveAgencyDayHour } from '../shared/liveScheduledHeadway.js';
import { periodKeyForHour } from '../shared/config.js';
import { routeGapsNow, snapshotsByRoute, type NetworkGapsNow } from '../shared/liveGapsNow.js';
import { liveGapsFileName, unpackRouteGaps, type LiveGapsFile } from '../shared/liveGapsFile.js';
import { LIVE_WHOLE_FILES_MAX } from '../shared/rules/live.js';
import { liveRouteNumber, type AgencySummary } from '../shared/liveAgency.js';
import { routeNames } from './routeNames.js';

const CACHE_MS = 30_000;
const cache = new Map<string, { at: number; body: string }>();

function json(body: unknown, status = 200, cacheControl = 'no-store', timing?: string): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheControl, ...(timing ? { 'Server-Timing': timing } : {}) } });
}

/**
 * CIV-6402: where one answer's time went, as a Server-Timing header (milliseconds): the half hour's snapshots, the other
 * files (summary, route names, the gaps file) and the calculation, plus how many snapshots there were. Read from any
 * request's response headers, so the Worker's own split is known without logging. A cached answer says so instead.
 */
export function gapsTiming(parts: { snapshots: number; snapshotsMs: number; filesMs: number; calcMs: number }): string {
  const ms = (x: number) => Math.round(x);
  return `snapshots;dur=${ms(parts.snapshotsMs)};desc="${parts.snapshots} snapshots", files;dur=${ms(parts.filesMs)}, calc;dur=${ms(parts.calcMs)}`;
}
export const GAPS_TIMING_CACHED = 'cache;desc="hit"';

async function handler(req: Request): Promise<Response> {
  const slug = new URL(req.url, 'http://localhost').searchParams.get('agency')?.trim().toLowerCase() ?? '';
  // Whitelist, as live-agency: an agency whose summary file is in the listing (Studio's agencies, YRT); only a
  // checked name reaches the files.
  if (!/^[a-z0-9-]+$/.test(slug)) return json({ error: 'unknown agency' }, 404);
  const files = liveFiles();
  if (!(await files.list()).includes(`${slug}-agency.json`)) return json({ error: 'unknown agency' }, 404);
  const source = nowSource();
  if (!source) return json({ noData: true });
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < CACHE_MS) return json(hit.body, 200, 'public, max-age=0, s-maxage=30', GAPS_TIMING_CACHED);
  try {
    let filesMs = 0;
    const timed = async <T>(work: Promise<T>): Promise<T> => { const at = performance.now(); try { return await work; } finally { filesMs += performance.now() - at; } };
    const raw = await timed(files.read(`${slug}-agency.json`));
    if (raw == null) return json({ noData: true });
    const summary = JSON.parse(raw) as AgencySummary;
    const now = nowSec();
    const period = periodKeyForHour(liveAgencyDayHour(slug, new Date(now * 1000)).hour);
    const names = await timed(routeNames(slug));
    const idNames = [...liveRouteIdNames(slug, names), ...names];
    // CIV-6302: each snapshot's cars listed by route once, for every route below. CIV-6402: the read is timed on its own.
    const readAt = performance.now();
    const snapshots = snapshotsByRoute(await source.snapshots(slug, now - NOW_WINDOW_MIN * 60, now));
    const snapshotsMs = performance.now() - readAt;
    const routes: NetworkGapsNow['routes'] = {};
    const idsOf = (short: string) => new Set(idNames.filter(([, n]) => n.shortName === short).map(([id]) => id));
    // CIV-6170: the one small file the daily build writes for this part of the day. A build from before it has none, so its
    // routes' own files are read, as before; never for more routes than the reader can hold (LIVE_WHOLE_FILES_MAX).
    const packed = period ? await timed(files.read(liveGapsFileName(slug, period)).catch(() => null)) : null;
    const calcAt = performance.now();
    if (packed && period) {
      const file = JSON.parse(packed) as LiveGapsFile;
      for (const row of summary.routes) {
        const route = file.routes[row.route];
        const ids = idsOf(liveRouteNumber(row));
        if (!route || !ids.size) continue;
        const dirs = routeGapsNow(unpackRouteGaps(route, period), snapshots, ids, now, period);
        if (dirs.length) routes[row.route] = dirs;
      }
    } else if (summary.routes.length <= LIVE_WHOLE_FILES_MAX) {
      await Promise.all(summary.routes.map(async row => {
        // The route's analysis, named by the summary's route key (the file the card reads), and its route_ids as live-recent
        // finds them: by the short name the card asks with.
        const short = liveRouteNumber(row);
        const file = await files.read(`${slug}-${row.route}-segments.json`).catch(() => null) ?? (short !== row.route ? await files.read(`${slug}-${short}-segments.json`).catch(() => null) : null);
        if (!file) return;
        const ids = idsOf(short);
        if (!ids.size) return;
        const dirs = routeGapsNow(JSON.parse(file), snapshots, ids, now, period);
        if (dirs.length) routes[row.route] = dirs;
      }));
    }
    // A build without the gaps file reads each route's file inside this part, so its calculation time includes those reads.
    const calcMs = performance.now() - calcAt;
    const body = JSON.stringify({ agency: slug, now, routes } satisfies NetworkGapsNow);
    cache.set(slug, { at: Date.now(), body });
    return json(body, 200, 'public, max-age=0, s-maxage=30', gapsTiming({ snapshots: snapshots.snapshots.length, snapshotsMs, filesMs, calcMs }));
  } catch {
    return json({ error: 'archive unavailable' }, 503);
  }
}

export default { fetch: handler };

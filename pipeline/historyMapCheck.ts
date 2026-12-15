/** CIV-6037: the comparison of a History rebuild with the live map, and what the upload asks of it (history-map-check.ts runs it). */
import { readFileSync } from 'node:fs';
import type { HistoryV2SidecarRoute } from '../shared/historyV2.js';

export interface MapCheck { slug: string; ok: boolean; reason?: string; releaseId?: string; compared: number; same: number; differ: Array<{ route: string; map: string; history: string }> }

/** The weekday reading with its keys in one order, so only values are compared. */
function reading(r: HistoryV2SidecarRoute): string {
  const sorted = (v: unknown): unknown => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v;
  return JSON.stringify(sorted(r.rep));
}

/** Compares the routes both sides have. A route only one side has isn't a reading difference (a supplemental feed's, say). */
export function compareWithMap(slug: string, map: Record<string, HistoryV2SidecarRoute>, history: Record<string, HistoryV2SidecarRoute>, allow = 0): MapCheck {
  const shared = Object.keys(map).filter(k => history[k]).sort();
  const differ = shared.filter(k => reading(map[k]) !== reading(history[k])).map(k => ({ route: k, map: reading(map[k]), history: reading(history[k]) }));
  const ok = shared.length > 0 && differ.length <= allow;
  return { slug, ok, ...(shared.length === 0 ? { reason: 'no route to compare' } : ok ? {} : { reason: `${differ.length} route(s) read differently from the live map` }), compared: shared.length, same: shared.length - differ.length, differ };
}

/** What the upload asks of the report before it writes a re-read. Returns the refusal, or null. */
export function mapCheckRefusal(slug: string, path: string | undefined): string | null {
  if (!path) return 'a re-read needs --map-check <report> (pipeline/history-map-check.ts): nothing shows this job reads routes as the live map does';
  let report: Partial<MapCheck>;
  try { report = JSON.parse(readFileSync(path, 'utf8')) as Partial<MapCheck>; } catch { return `could not read the map check ${path}`; }
  if (report.slug !== slug) return `the map check is for ${report.slug}, not ${slug}`;
  return report.ok === true && (report.compared ?? 0) > 0 ? null : `the map check failed: ${report.reason ?? 'no result'}`;
}

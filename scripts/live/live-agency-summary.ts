/**
 * Build the Live agency dashboard file (CIV-262) from the route analysis files that exist.
 *
 *   npx tsx scripts/live/live-agency-summary.ts [agency=ttc]
 *
 * Reads ../_live-data/out/<agency>-<route>-segments.json for every route with Live analysis (shared/livePollingConfig
 * LIVE_ANALYSIS_ROUTES), leaves held routes out (LIVE_DASHBOARD_HOLD, or failing qualityHold) and lists them, counts the agency's routes in its
 * timetable (gtfs/candidates/surface, or the newest feed under surface-feeds/) and adds stop positions for the map. Writes
 * ../_live-data/out/<agency>-agency.json, which /api/live-agency serves. Light: it reads a few small files, no analysis.
 * Set LIVE_DATA to use another data folder.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import { LIVE_ANALYSIS_ROUTES } from '../../shared/livePollingConfig';
import { LIVE_DASHBOARD_HOLD, LIVE_DASHBOARD_UNCERTAIN_START, liveRouteKey, qualityHold, type LiveV3 } from '../../shared/liveDashboard';
import { agencySummary, type AgencyHeldRoute, type AgencyRouteInput } from '../../shared/liveAgency';
import { getRouteLabel, routeLabelParts } from '../../shared/routeDisplay';
import { nameCase } from '../../shared/format';
import { LIVE_MIN_ANALYSED_SHARE } from '../../shared/rules/live';
import { mapStopIdOf } from '../../shared/liveStopIds';
import { parseCsv } from '../../pipeline/parseGtfs';
import { loadLiveAgencyConfig } from './live-agency-config';

/** CIV-4867: quote-aware CSV records, fields may be quoted with "" inside (one parser for the Live scripts). */
export function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let field = '', row: string[] = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') quoted = false; else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * CIV-5673 (#2381): quote-aware records keyed by the header; `keep` drops rows as they are read. segment-delay's
 * readCsvFile reads through it: its own comma split shifted every field after "DOWNTOWN BURLINGTON, JOHN ST".
 * CIV-5850: through the shared CSV parser, so a quoted newline stays in its field (splitting into lines first cut
 * such a field in two). The text is already whole in memory (callers readFileSync it); short rows keep '' padding.
 */
export function readCsvByLine(text: string, keep?: (row: Record<string, string>) => boolean): Record<string, string>[] {
  const rows = parseCsv<Record<string, string>>(text);
  const keys = [...new Set(rows.flatMap(r => Object.keys(r).filter(k => k !== '__parsed_extra')))];
  const out = rows.map(r => Object.fromEntries(keys.map(k => [k, r[k] ?? ''])));
  return keep ? out.filter(keep) : out;
}

/** Quote-aware CSV (stop and route names hold commas), as records keyed by the header. */
export function readCsv(text: string): Record<string, string>[] {
  const rows = csvRows(text);
  const [head = [], ...body] = rows;
  const keys = head.map(k => k.replace(/^﻿/, '').trim());
  return body.map(r => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** Builds and writes `<out>/<agency>-agency.json` from the route files in `out` (the timetable in `gtfs`). Returns the line the CLI prints. */
export function writeAgencySummary(agency: string, gtfs: string, out: string): string {
  const routesTxt = readCsv(readFileSync(resolve(gtfs, 'routes.txt'), 'utf8'));
  const byShort = new Map(routesTxt.map(r => [r.route_short_name || r.route_id, r]));
  // Analysis files are keyed by the live feed's route_id; for most agencies that is the route number, for some (Hamilton) not.
  const byId = new Map(routesTxt.map(r => [r.route_id, r]));
  const totalRoutes = byShort.size;

  // Every route with an analysis file (plus the configured ones, so a missing file is reported), held ones listed apart.
  // Plain string matching, no pattern built from the command line.
  const prefix = `${agency}-`, suffix = '-segments.json';
  const analysed = readdirSync(out).filter(f => f.startsWith(prefix) && f.endsWith(suffix)).map(f => f.slice(prefix.length, -suffix.length)).filter(r => /^[A-Za-z0-9]+$/.test(r));
  const keys = [...new Set([...LIVE_ANALYSIS_ROUTES.filter(k => k.startsWith(`${agency}::`)).map(k => k.slice(agency.length + 2)), ...analysed])]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const held: AgencyHeldRoute[] = Object.keys(LIVE_DASHBOARD_HOLD).filter(k => k.startsWith(`${agency}::`)).map(k => ({ route: k.slice(agency.length + 2) }));
  const routes: AgencyRouteInput[] = [];
  const missing: string[] = [];
  for (const route of keys) {
    if (held.some(h => h.route === route)) continue;
    const file = resolve(out, `${agency}-${route}-segments.json`);
    if (!existsSync(file)) { missing.push(route); continue; }
    const v3 = (JSON.parse(readFileSync(file, 'utf8')) as { v3?: LiveV3 }).v3;
    if (!v3 || v3.schema !== 3) { missing.push(route); continue; }
    const r = byShort.get(route) ?? byId.get(route);
    // CIV-2000: the quality check runs on every build; a held route is listed with its name and swap rate (Studio lists it).
    const hold = qualityHold(v3, liveRouteKey(agency, route));
    if (hold) { held.push({ route, mode: Number(r?.route_type ?? 3), longName: r?.route_long_name || null, swapRate: v3.swaps.rate, reason: hold }); continue; }
    // CIV-1896: named by the route's own number (Hamilton's files are keyed by route_id 5687, its riders know it as 01).
    const shortName = r?.route_short_name || route;
    // The route card's title rule (until the one route-label helper, UI step 9, reaches this branch).
    const label = nameCase(getRouteLabel(shortName, r?.route_long_name || null), 'route');
    const parts = routeLabelParts(shortName, r?.route_long_name || null);
    const titleLabel = nameCase([parts.primary, parts.secondary].filter(Boolean).join(' '), 'route');
    routes.push({ route, shortName, label, titleLabel, mode: Number(r?.route_type ?? 3), longName: r?.route_long_name || null, v3, uncertainStart: LIVE_DASHBOARD_UNCERTAIN_START[`${agency}::${route}`] ?? [] });
  }
  const summary = agencySummary({ agency, totalRoutes, routes, held });

  // Stop positions for the map (only the stops the page shows).
  const wanted = new Set([...summary.worstStops.map(s => s.stopId), ...[...summary.delayStarts, ...summary.bunchingForms].flatMap(s => [s.fromStopId, s.toStopId])]);
  const pos = new Map<string, [number, number]>();
  // CIV-5258: the route files name stops by the map's stop ID (shared/liveStopIds.ts), so the timetable's stops are read the same way.
  const codes = loadLiveAgencyConfig(agency).timetableStopCodes;
  for (const s of readCsv(readFileSync(resolve(gtfs, 'stops.txt'), 'utf8'))) {
    const id = mapStopIdOf(s, codes);
    if (wanted.has(id)) pos.set(id, [Number(s.stop_lat), Number(s.stop_lon)]);
  }
  for (const s of summary.worstStops) { const p = pos.get(s.stopId); if (p) { s.lat = p[0]; s.lon = p[1]; } }
  for (const s of [...summary.delayStarts, ...summary.bunchingForms]) { s.from = pos.get(s.fromStopId); s.to = pos.get(s.toStopId); }

  const file = resolve(out, `${agency}-agency.json`);
  writeFileSync(file, JSON.stringify(summary));
  return `live-agency-summary: ${summary.covered.length} of ${totalRoutes} ${agency} routes (${held.length} held${missing.length ? `, no analysis file: ${missing.join(', ')}` : ''}) -> ${file}`;
}

/**
 * The timetable the summary reads (#1491): gtfs/candidates/surface when it holds one, else the newest feed under
 * gtfs/candidates/surface-feeds/ (the folders live:analyze reads; the analysis itself passes its newest feed too).
 */
export function summaryTimetable(data: string): string {
  const surface = resolve(data, 'gtfs/candidates/surface');
  if (existsSync(resolve(surface, 'routes.txt'))) return surface;
  const feeds = resolve(data, 'gtfs/candidates/surface-feeds');
  const newest = existsSync(feeds) ? readdirSync(feeds).filter(d => existsSync(resolve(feeds, d, 'routes.txt'))).sort().pop() : undefined;
  return newest ? resolve(feeds, newest) : surface;
}

/**
 * Why the refresh must not publish, or null (2026-12-13): fewer than LIVE_MIN_ANALYSED_SHARE of the timetable's routes
 * analysed (ranked or held) means the analysis broke, not that the routes went quiet.
 */
export function analysedShareProblem(summary: { totalRoutes: number; routes: unknown[]; held: unknown[] }, attempted?: number): string | null {
  const analysed = summary.routes.length + summary.held.length;
  // CIV-5681: the share is of the routes the run set out to analyse (live-analyze.sh passes how many), where it says: Studio's
  // run fetches only the followed routes (33 of the TTC's 225), so against the timetable it read "broke" every time and TTC's
  // Studio files stayed at Dec 13. Without the count, the timetable's routes, as before.
  const base = attempted != null && attempted > 0 ? Math.min(attempted, summary.totalRoutes || attempted) : summary.totalRoutes;
  if (base > 0 && analysed >= LIVE_MIN_ANALYSED_SHARE * base) return null;
  return `live-agency-summary: only ${analysed} of ${base} routes were analysed (under ${Math.round(LIVE_MIN_ANALYSED_SHARE * 100)}%); the analysis broke, so nothing is published.`;
}

function main() {
  const agency = process.argv[2] ?? 'ttc';
  const data = resolve(process.env.LIVE_DATA ?? '../_live-data');
  const out = resolve(data, 'out');
  console.log(writeAgencySummary(agency, summaryTimetable(data), out));
  if (process.argv.includes('--check-share')) {
    const at = process.argv.indexOf('--attempted');
    const attempted = at > 0 ? Number(process.argv[at + 1]) : undefined;
    const problem = analysedShareProblem(JSON.parse(readFileSync(resolve(out, `${agency}-agency.json`), 'utf8')), Number.isFinite(attempted) ? attempted : undefined);
    if (problem) { console.error(problem); process.exit(1); }
  }
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('live-agency-summary.ts')) main();

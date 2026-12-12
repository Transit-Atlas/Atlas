/**
 * CIV-5296 whole-network spot check (read-only; study tag only, never merged). Ryan, 2026-12-12: "Yes to all 3".
 * For every public agency: pick sample routes from its live archived GTFS zip (the busiest route on a weekday, a night
 * route, a branching route), count from the GTFS itself (each direction's first and last trip, trips per period, the
 * typical gap), call the MCP tools directly (route_frequency, stop_frequency, route_standards; a local server reading the
 * live release, no AI model), and list where the two disagree.
 *
 *   npx tsx scripts/research/civ5296/spot-check.ts sample <shard> <shards> <out.json>   GTFS side (R2 archive, read-only keys)
 *   npx tsx scripts/research/civ5296/spot-check.ts call <samples.json> <answers.json>   MCP side
 *   npx tsx scripts/research/civ5296/spot-check.ts compare <out.md> <samples.json...>  (answers next to each samples file)
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { parseCsv, synthesizeCalendarFromDates } from '../../../pipeline/parseGtfs';
import { detectReferenceDate } from '../../../pipeline/transit-calendar';
import { r2GetArchiveBuffer, r2ListArchiveObjects } from '../../../pipeline/r2';
import { newestArchivedZipStem } from '../../../pipeline/archiveSelection';
import { TIME_PERIODS } from '../../../shared/rules/periods';
import { MCP_GRADER_CLIENT } from '../../../shared/mcpTestTally';
import type { GtfsCalendar, GtfsCalendarDate } from '../../../types/gtfs';

const ROOT = resolve(import.meta.dirname, '../../..');
const MAX_ZIP_BYTES = 600 * 1024 * 1024;
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

interface DirFigures { dir: string; trips: number; firstMin: number; lastMin: number; firstStop: string; periods: Record<string, { trips: number; medianGap: number | null }> }
interface RouteSample { kind: string[]; routeId: string; name: string; trips: number; dirs: DirFigures[] }
interface StopSample { stopName: string; route: string; dirs: Array<{ dir: string; towards: string; periods: Record<string, { trips: number; medianGap: number | null }> }> }
interface AgencySample { slug: string; agency: string; date?: string; skipped?: string; routes: RouteSample[]; stop?: StopSample }

const toMin = (t: string | undefined): number | null => {
  const m = /^\s*(\d+):(\d{2})(?::(\d{2}))?/.exec(t ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const periodOf = (min: number): string | null => TIME_PERIODS.find(p => min >= p.startHour * 60 && min < p.endHour * 60)?.label ?? null;
function periodFigures(starts: number[]): Record<string, { trips: number; medianGap: number | null }> {
  const out: Record<string, { trips: number; medianGap: number | null }> = {};
  for (const p of TIME_PERIODS) {
    const inP = starts.filter(s => s >= p.startHour * 60 && s < p.endHour * 60).sort((a, b) => a - b);
    const gaps = inP.slice(1).map((s, i) => s - inP[i]);
    out[p.label] = { trips: inP.length, medianGap: median(gaps) };
  }
  return out;
}
const ymdDate = (ymd: string) => new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))));
const addDays = (ymd: string, n: number) => new Date(ymdDate(ymd).getTime() + n * 86400000).toISOString().slice(0, 10).replaceAll('-', '');

function activeServices(calendar: GtfsCalendar[], dates: GtfsCalendarDate[], ymd: string): Set<string> {
  const day = DAYS[ymdDate(ymd).getUTCDay()];
  const on = new Set(calendar.filter(c => c.start_date <= ymd && c.end_date >= ymd && c[day] === '1').map(c => c.service_id));
  for (const d of dates) if (d.date === ymd) { if (d.exception_type === '1') on.add(d.service_id); else on.delete(d.service_id); }
  return on;
}

async function sampleAgency(slug: string, agency: string, cfg: Record<string, any>): Promise<AgencySample> {
  const base: AgencySample = { slug, agency, routes: [] };
  if (cfg.supplementalFeedUrls?.length) return { ...base, skipped: 'supplemental feeds' };
  // No recorded key: the newest archived zip, as refresh reads it (#1423).
  const stem = cfg.lastRawArchiveKey ?? (process.env.SPOT_ZIP_DIR ? slug : newestArchivedZipStem(await r2ListArchiveObjects(`gtfs/archive/${slug}/`), cfg, new Date().toISOString().slice(0, 10).replaceAll('-', '')));
  if (!stem) return { ...base, skipped: 'no archived live zip' };
  // SPOT_ZIP_DIR=<dir> reads <dir>/<slug>.zip instead (a local trial without archive keys).
  const buf = process.env.SPOT_ZIP_DIR ? readFileSync(resolve(process.env.SPOT_ZIP_DIR, `${slug}.zip`)) : await r2GetArchiveBuffer(`gtfs/archive/${slug}/${stem}.zip`);
  if (!buf) return { ...base, skipped: 'live zip missing from archive' };
  if (buf.length > MAX_ZIP_BYTES) return { ...base, skipped: `zip ${Math.round(buf.length / 1e6)} MB` };
  const zip = await JSZip.loadAsync(buf);
  const entry = (name: string) => zip.file(name) ?? zip.file(Object.keys(zip.files).find(f => f.endsWith(`/${name}`)) ?? '');
  const rows = async <T>(name: string): Promise<T[]> => { const e = entry(name); return e ? parseCsv<T>(await e.async('text')) : []; };
  if ((await rows('frequencies.txt')).length) return { ...base, skipped: 'frequencies.txt (headway-based trips)' };
  const calendar = await rows<GtfsCalendar>('calendar.txt');
  const calendarDates = await rows<GtfsCalendarDate>('calendar_dates.txt');
  const excluded = new Set<string>(cfg.excludeRouteShortNames ?? []);
  const routes = (await rows<Record<string, string>>('routes.txt')).filter(r => !excluded.has(r.route_short_name ?? ''));
  const routeById = new Map(routes.map(r => [r.route_id, r]));
  const trips = (await rows<Record<string, string>>('trips.txt')).filter(t => routeById.has(t.route_id));
  const stops = new Map((await rows<Record<string, string>>('stops.txt')).map(s => [s.stop_id, s.stop_name]));
  // As processing reads it: a feed with calendar_dates only gets a calendar built from them first.
  const refCalendar = calendar.length ? calendar : synthesizeCalendarFromDates(calendarDates);
  const ref = detectReferenceDate(refCalendar, calendarDates, trips as unknown as Array<{ service_id: string }>);
  // The first Tuesday to Thursday from the reference date with service.
  let date: string | null = null;
  let on = new Set<string>();
  for (let i = 0; i < 21 && !date; i++) {
    const d = addDays(ref, i);
    if (![2, 3, 4].includes(ymdDate(d).getUTCDay())) continue;
    on = activeServices(calendar, calendarDates, d);
    if (trips.some(t => on.has(t.service_id))) date = d;
  }
  if (!date) return { ...base, skipped: `no weekday service within 3 weeks of ${ref}` };
  const dayTrips = trips.filter(t => on.has(t.service_id));
  const tripsByRoute = new Map<string, Array<Record<string, string>>>();
  for (const t of dayTrips) tripsByRoute.set(t.route_id, [...(tripsByRoute.get(t.route_id) ?? []), t]);
  const busiest = [...tripsByRoute.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
  const tripInfo = new Map(dayTrips.map(t => [t.trip_id, { route: t.route_id, dir: t.direction_id || (t.trip_headsign ? `to ${t.trip_headsign}` : ''), firstSeq: Infinity, first: 0, firstStop: '', lastSeq: -1, lastStop: '' }]));
  const atStop = new Map<string, Array<{ trip: string; min: number; seq: number }>>();
  const st = entry('stop_times.txt');
  if (!st) return { ...base, skipped: 'no stop_times.txt' };
  await new Promise<void>((done, fail) => {
    Papa.parse(st.nodeStream('nodebuffer') as unknown as Readable, {
      header: true, skipEmptyLines: true,
      step: (res: Papa.ParseStepResult<Record<string, string>>) => {
        const r = res.data; const info = tripInfo.get(r.trip_id);
        if (!info) return;
        const seq = Number(r.stop_sequence); const min = toMin(r.departure_time || r.arrival_time);
        if (seq < info.firstSeq && min != null) { info.firstSeq = seq; info.first = min; info.firstStop = r.stop_id; }
        if (seq > info.lastSeq) { info.lastSeq = seq; info.lastStop = r.stop_id; }
        if (info.route === busiest && min != null && r.pickup_type !== '1') atStop.set(r.stop_id, [...(atStop.get(r.stop_id) ?? []), { trip: r.trip_id, min, seq }]);
      },
      complete: () => done(), error: (e: Error) => fail(e),
    } as Papa.ParseConfig<Record<string, string>>);
  });
  const timed = [...tripInfo.entries()].filter(([, i]) => i.firstSeq !== Infinity);
  // No direction_id or headsign: each trip's direction is where it ends.
  for (const [, i] of timed) if (!i.dir) i.dir = `ends ${stops.get(i.lastStop) ?? i.lastStop}`;
  const routeName = (id: string) => { const r = routeById.get(id)!; return r.route_short_name || r.route_long_name || id; };
  const figuresFor = (routeId: string): DirFigures[] => {
    const byDir = new Map<string, Array<{ first: number; firstStop: string }>>();
    for (const [, i] of timed) if (i.route === routeId) byDir.set(i.dir, [...(byDir.get(i.dir) ?? []), i]);
    return [...byDir.entries()].map(([dir, list]) => {
      const starts = list.map(x => x.first).sort((a, b) => a - b);
      const firstStop = list.find(x => x.first === starts[0])!.firstStop;
      return { dir, trips: starts.length, firstMin: starts[0], lastMin: starts.at(-1)!, firstStop: stops.get(firstStop) ?? firstStop, periods: periodFigures(starts) };
    });
  };
  const picks = new Map<string, string[]>();
  const pick = (id: string | undefined, kind: string) => { if (id) picks.set(id, [...(picks.get(id) ?? []), kind]); };
  pick(busiest, 'busiest');
  const nightCount = (id: string) => timed.filter(([, i]) => i.route === id && i.first >= 23 * 60).length;
  pick([...tripsByRoute.keys()].filter(id => nightCount(id) >= 2).sort((a, b) => nightCount(b) - nightCount(a))[0], 'night');
  const branches = (id: string) => {
    const ends = new Map<string, Map<string, number>>();
    for (const [, i] of timed) if (i.route === id) { const m = ends.get(i.dir) ?? new Map(); m.set(i.lastStop, (m.get(i.lastStop) ?? 0) + 1); ends.set(i.dir, m); }
    return Math.max(0, ...[...ends.values()].map(m => [...m.values()].filter(n => n >= 3).length));
  };
  pick([...tripsByRoute.keys()].filter(id => branches(id) >= 2).sort((a, b) => tripsByRoute.get(b)!.length - tripsByRoute.get(a)!.length)[0], 'branching');
  const sample: AgencySample = {
    ...base, date,
    routes: [...picks.entries()].map(([id, kind]) => ({ kind, routeId: id, name: routeName(id), trips: tripsByRoute.get(id)!.length, dirs: figuresFor(id) })),
  };
  // The busiest route's busiest stop: its departures per direction, toward where the trips end.
  const [stopId, deps] = [...atStop.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (stopId && busiest) {
    const byDir = new Map<string, number[]>();
    const towards = new Map<string, string>();
    for (const d of deps!) {
      const info = tripInfo.get(d.trip)!;
      if (info.lastStop === stopId) continue; // trips that end here leave no departure
      byDir.set(info.dir, [...(byDir.get(info.dir) ?? []), d.min]);
      towards.set(info.dir, stops.get(info.lastStop) ?? info.lastStop);
    }
    sample.stop = { stopName: stops.get(stopId) ?? stopId, route: routeName(busiest), dirs: [...byDir.entries()].map(([dir, mins]) => ({ dir, towards: towards.get(dir)!, periods: periodFigures(mins) })) };
  }
  return sample;
}

async function sample(shard: number, shards: number, out: string) {
  const catalog = (JSON.parse(readFileSync(resolve(ROOT, 'public/data/catalog-public.json'), 'utf8')) as { agencies: Array<{ slug: string; name: string }> }).agencies;
  const only = process.env.SPOT_ONLY?.split(',');
  const mine = catalog.filter((a, i) => (only ? only.includes(a.slug) : i % shards === shard));
  const results: AgencySample[] = [];
  for (const a of mine) {
    let cfg: Record<string, any> = {};
    try { cfg = JSON.parse(readFileSync(resolve(ROOT, 'config/agencies', `${a.slug}.json`), 'utf8')); } catch { /* none */ }
    const t0 = Date.now();
    try { results.push(await sampleAgency(a.slug, a.name, cfg)); } catch (err) { results.push({ slug: a.slug, agency: a.name, routes: [], skipped: `error: ${err instanceof Error ? err.message : err}` }); }
    console.log(`${a.slug}: ${results.at(-1)!.skipped ?? `${results.at(-1)!.routes.length} routes`} (${Math.round((Date.now() - t0) / 1000)} s)`);
    writeFileSync(out, JSON.stringify(results));
  }
}

/** One local MCP server (the live release, as the hosted one reads it), calls sent a few at a time. */
async function call(samplesPath: string, out: string) {
  const samples = JSON.parse(readFileSync(samplesPath, 'utf8')) as AgencySample[];
  const calls: Array<[string, Record<string, unknown>]> = [];
  for (const s of samples) {
    if (s.skipped) continue;
    for (const r of s.routes) calls.push(['route_frequency', { agency: s.agency, route: r.name, day: 'Weekday' }]);
    if (s.stop) calls.push(['stop_frequency', { agency: s.agency, stop: s.stop.stopName, day: 'Weekday' }]);
    calls.push(['route_standards', { agency: s.agency, every: 30, periods: ['Midday'], day: 'Weekday' }]);
  }
  const server = spawn(process.execPath, [resolve(ROOT, 'node_modules/tsx/dist/cli.mjs'), resolve(ROOT, 'mcp/atlas-mcp.ts')], {
    cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ATLAS_MCP_RELOAD: '0' },
  });
  const waiting = new Map<number, (m: { result?: unknown; error?: unknown }) => void>();
  let buf = '';
  server.stdout.on('data', (d: Buffer) => {
    buf += d;
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      try { const m = JSON.parse(line) as { id?: number }; if (typeof m.id === 'number') waiting.get(m.id)?.(m); } catch { /* log line */ }
    }
  });
  const ask = (id: number, method: string, params: unknown) => new Promise<{ result?: unknown; error?: unknown }>(res => {
    const timer = setTimeout(() => { waiting.delete(id); res({ error: 'timed out after 120 s' }); }, 120_000);
    waiting.set(id, m => { clearTimeout(timer); waiting.delete(id); res(m); });
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  await ask(0, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: MCP_GRADER_CLIENT, version: '1' } });
  const answers: Array<{ call: [string, Record<string, unknown>]; result: unknown }> = new Array(calls.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < calls.length; i = next++) {
      const [name, args] = calls[i];
      const m = await ask(i + 1, 'tools/call', { name, arguments: { ...args, question: `CIV-5296 spot check ${name}`, question_id: `c5296${String(i).padStart(5, '0')}` } });
      answers[i] = { call: calls[i], result: m.result ?? m.error };
      if (i % 50 === 0) { console.log(`${i + 1} of ${calls.length}`); writeFileSync(out, JSON.stringify(answers.filter(Boolean))); }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  writeFileSync(out, JSON.stringify(answers));
  console.log(`${calls.length} calls answered: ${out}`);
  server.kill();
}

/** The answer's JSON (the tool's text after "ok: true"), or the error text. */
function answerJson(result: unknown): { ok: boolean; json?: any; text: string } {
  const r = result as { content?: Array<{ text?: string }>; isError?: boolean } | string | undefined;
  const text = typeof r === 'string' ? r : (r?.content ?? []).map(c => c.text ?? '').join('\n') || JSON.stringify(r ?? null);
  const at = text.indexOf('{');
  try { return { ok: !(typeof r === 'object' && r?.isError), json: at >= 0 ? JSON.parse(text.slice(at)) : undefined, text }; } catch { return { ok: false, text }; }
}
const clockMin = (s: string | undefined): number | null => {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)(\s*\(after midnight\))?$/i.exec((s ?? '').trim());
  if (!m) return null;
  let h = Number(m[1]) % 12; if (m[3].toUpperCase() === 'PM') h += 12;
  return h * 60 + Number(m[2] ?? 0) + (m[4] ? 1440 : 0);
};
const sameClock = (mcp: number, gtfs: number) => Math.min(Math.abs(mcp - gtfs), Math.abs(mcp + 1440 - gtfs), Math.abs(mcp - 1440 - gtfs)) <= 5;
const waitClose = (mcp: number, gtfs: number) => Math.abs(mcp - gtfs) <= Math.max(5, 0.3 * gtfs);
const everyOf = (s: unknown): number | null => { const m = /every (\d+) min/.exec(String(s ?? '')); return m ? Number(m[1]) : null; };

interface Finding { kind: string; slug: string; agency: string; route?: string; detail: string }

function compareOne(s: AgencySample, answers: Array<{ call: [string, Record<string, unknown>]; result: unknown }>): Finding[] {
  const out: Finding[] = [];
  const f = (kind: string, detail: string, route?: string) => out.push({ kind, slug: s.slug, agency: s.agency, route, detail });
  const mine = answers.filter(a => a.call[1].agency === s.agency);
  for (const r of s.routes) {
    const a = mine.find(x => x.call[0] === 'route_frequency' && x.call[1].route === r.name);
    const ans = a ? answerJson(a.result) : null;
    if (!ans?.json || !ans.ok || !Array.isArray(ans.json.periods)) { f('no-answer', `route_frequency gave no figures: ${(ans?.text ?? 'no call').slice(0, 160)}`, r.name); continue; }
    const j = ans.json;
    // Each direction's first and last trip: every MCP direction should match some GTFS direction within 5 minutes.
    for (const d of (j.directionSpans ?? []) as Array<{ direction: string; first?: string; last?: string }>) {
      const first = clockMin(d.first); const last = clockMin(d.last);
      if (first == null || last == null) continue;
      // Atlas's directions can join several GTFS headsigns, so first and last may come from different ones.
      const match = r.dirs.some(g => sameClock(first, g.firstMin)) && r.dirs.some(g => sameClock(last, g.lastMin));
      if (!match) f('span', `${d.direction}: MCP ${d.first}–${d.last}; GTFS ${r.dirs.map(g => `dir ${g.dir || '-'} from ${g.firstStop} ${fmt(g.firstMin)}–${fmt(g.lastMin)}`).join('; ')}`, r.name);
    }
    for (const p of j.periods as Array<{ period: string; waitMinutes?: number | null; shown?: string }>) {
      const label = String(p.period).replace(/\s*\(.*$/, '');
      const g = r.dirs.map(d => d.periods[label]).filter(Boolean);
      const gtfsTrips = Math.max(0, ...g.map(x => x.trips));
      const gaps = g.map(x => x.medianGap).filter((x): x is number => x != null);
      const slower = gaps.length ? Math.max(...gaps) : null;
      if (typeof p.waitMinutes === 'number' && gtfsTrips === 0) f('runs', `${label}: MCP every ${p.waitMinutes} min; GTFS has no trips starting then`, r.name);
      else if (typeof p.waitMinutes === 'number' && !/irregular/i.test(p.shown ?? '') && slower != null && !waitClose(p.waitMinutes, slower) && !gaps.some(x => waitClose(p.waitMinutes!, x))) {
        f('wait', `${label}: MCP every ${p.waitMinutes} min ("${p.shown}"); GTFS typical gap by direction ${gaps.map(x => Math.round(x)).join(' / ')} min (${g.map(x => x.trips).join(' / ')} trips)`, r.name);
      }
    }
    const listed = new Set((j.periods as Array<{ period: string; waitMinutes?: number | null }>).filter(p => typeof p.waitMinutes === 'number').map(p => String(p.period).replace(/\s*\(.*$/, '')));
    for (const p of TIME_PERIODS) {
      const g = r.dirs.map(d => d.periods[p.label]);
      if (!listed.has(p.label) && g.every(x => x && x.trips >= 6)) f('runs', `${p.label}: GTFS has ${g.map(x => x.trips).join(' / ')} trips by direction; MCP lists no figure`, r.name);
    }
  }
  // stop_frequency: the busiest route's figure at its busiest stop.
  if (s.stop) {
    const a = mine.find(x => x.call[0] === 'stop_frequency');
    const ans = a ? answerJson(a.result) : null;
    const row = ans?.json?.routes?.find((x: { route: string }) => x.route === s.stop!.route);
    if (!ans?.json) f('no-answer', `stop_frequency at ${s.stop.stopName}: ${(ans?.text ?? 'no call').slice(0, 160)}`, s.stop.route);
    else if (!row) f('stop-route', `stop_frequency at ${s.stop.stopName} (matched "${ans.json.matched}") lists no row for route ${s.stop.route}; GTFS has ${s.stop.dirs.map(d => Object.values(d.periods).reduce((n, x) => n + x.trips, 0)).join(' / ')} departures`, s.stop.route);
    else {
      for (const dest of row.destinations ?? []) for (const [period, shown] of Object.entries(dest.periods ?? {})) {
        const n = everyOf(shown); if (n == null) continue;
        const label = period.replace(/\s*\(.*$/, '');
        const gaps = s.stop.dirs.map(d => d.periods[label]?.medianGap).filter((x): x is number => x != null);
        if (gaps.length && !gaps.some(x => waitClose(n, x))) f('stop-wait', `${s.stop.stopName} toward ${dest.towards ?? '(loop)'} ${label}: MCP "${shown}"; GTFS gaps by direction ${gaps.map(x => Math.round(x)).join(' / ')} min`, s.stop.route);
      }
    }
  }
  // route_standards at every 30 min, midday: each sampled route's pass or fail against the GTFS midday gap.
  const std = mine.find(x => x.call[0] === 'route_standards');
  const sj = std ? answerJson(std.result).json : null;
  if (sj?.missesByPartOfDay) {
    const misses = new Set<string>(sj.missesByPartOfDay.Midday?.routes ?? []);
    for (const r of s.routes) {
      const gaps = r.dirs.map(d => d.periods.Midday?.medianGap).filter((x): x is number => x != null);
      if (!gaps.length) continue;
      const slower = Math.max(...gaps);
      if (misses.has(r.name) && slower <= 22) f('standards', `every 30 midday: MCP says it misses; GTFS midday gaps ${gaps.map(Math.round).join(' / ')} min`, r.name);
      if (!misses.has(r.name) && slower >= 40 && Number(sj.tested) > 0) f('standards', `every 30 midday: MCP doesn't list it as missing; GTFS midday gaps ${gaps.map(Math.round).join(' / ')} min`, r.name);
    }
  }
  return out;
}
const fmt = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

function compare(outMd: string, samplePaths: string[]) {
  const findings: Finding[] = [];
  let agencies = 0, skipped = 0, routes = 0;
  const skips = new Map<string, number>();
  for (const p of samplePaths) {
    const samples = JSON.parse(readFileSync(p, 'utf8')) as AgencySample[];
    const answersFile = p.replace(/samples(-\d+)?\.json$/, 'answers$1.json');
    const answers = (existsSync(answersFile) ? JSON.parse(readFileSync(answersFile, 'utf8')) : []) as Array<{ call: [string, Record<string, unknown>]; result: unknown }>;
    for (const s of samples) {
      agencies++;
      if (s.skipped) { skipped++; const k = s.skipped.replace(/\d+ MB/, 'over 600 MB').replace(/^error: .*/, 'error').replace(/within 3 weeks of \d+/, 'near the reference date'); skips.set(k, (skips.get(k) ?? 0) + 1); continue; }
      routes += s.routes.length;
      findings.push(...compareOne(s, answers.filter(Boolean)));
    }
  }
  writeFileSync(outMd.replace(/\.md$/, '.json'), JSON.stringify(findings, null, 1));
  const kinds = new Map<string, Finding[]>();
  for (const x of findings) kinds.set(x.kind, [...(kinds.get(x.kind) ?? []), x]);
  const lines = [
    `# CIV-5296 spot check: ${agencies} agencies, ${agencies - skipped} read, ${routes} routes`,
    '', `Skipped: ${[...skips.entries()].map(([k, n]) => `${k} ${n}`).join('; ') || 'none'}`, '',
    `Findings by kind: ${[...kinds.entries()].map(([k, v]) => `${k} ${v.length}`).join(', ') || 'none'}`, '',
  ];
  for (const [k, v] of kinds) {
    lines.push(`## ${k} (${v.length})`, '');
    for (const x of v) lines.push(`- ${x.slug} ${x.route ?? ''}: ${x.detail}`);
    lines.push('');
  }
  writeFileSync(outMd, lines.join('\n'));
  console.log(lines.slice(0, 6).join('\n'));
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'sample') await sample(Number(rest[0]), Number(rest[1]), rest[2]);
else if (cmd === 'call') await call(rest[0], rest[1]);
else if (cmd === 'compare') compare(rest[0], rest.slice(1));
else { console.error('usage: spot-check.ts sample|call|compare ...'); process.exit(2); }

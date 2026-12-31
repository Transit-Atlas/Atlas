#!/usr/bin/env npx tsx
/**
 * CIV-3951 (CIV-3948 b): compares a cloud dry run of a change with the dry run of its base on main (dryrun-tag.yml
 * builds both in one run) and writes one summary: how many agencies changed outside the target first (Strategy,
 * CIV-3955), then counts by kind, each with up to 20 example rows. Read-only: it reads the two sides' downloaded
 * artifacts and writes only --out and --json.
 *
 * A side is a folder holding that side's two dry-run artifacts, downloaded as they were uploaded:
 *   report/   rebuild-report-dry-run-<run>-<side>: derived-reprocess/{report,period-figures,trips-summary,build-settings}.json
 *             and release-diff/*.json
 *   agencies/ rebuild-all-agency-json-<run>-<side>: <slug>.json for every processed agency, and (CIV-4357)
 *             stops-meta/<slug>-stops-meta.json, each stop's routes and direction tag, and (CIV-4437)
 *             stop-edges/<slug>-stop-edges.json, each row's first / last / count at its stops
 * Files are found by name anywhere under the side, so a flatter download works too.
 *
 * Kinds:
 * - Headways: the map and filter figures, direction figures and card headlines, as diff-period-figures.ts reads them.
 * - Map colours (CIV-7046): each line's colour on the map, for the whole day and in every part of the day, by the map's own rule run by each
 *   side's own code (mapColourDiffs.ts), and route rows added or gone. The stored tier is a card-rows field.
 * - Map overlays (CIV-4519): the stretches the max-headway filter draws on a row that doesn't fully meet it, per period
 *   and setting, each side drawn by its own code (overlayDiffs.ts).
 * - Trip counts: each route row's departures in the day, and each agency's trips file.
 * - Night values: each route row's night flags (all night, every 30, 60, 90).
 * - Stop figures: each stop's all-day figure, tier and period figures on each route row, and each stop card's figure
 *   change (CIV-5703), grouped by its stops.
 * - Card rows (CIV-4009): every other field of a route row that changed (stretch roles and pieces, named rows, the measuring
 *   stop...), one line per row naming the fields, so a change to how the card builds its rows never reads as "0 changed".
 * - Stop cards (CIV-4743): each destination row a stop card builds in the browser, per route, day, stop and period, each side
 *   built by its own code (stopCardDiffs.ts), grouped by route, day, period and destination with the number of stops; a
 *   group whose figure changed counts under stop figures instead (CIV-5703).
 * - Stop directions (CIV-4357): each stop's direction tag (Northbound...) in the stops-meta file, added, dropped or flipped.
 * - Stop edges (CIV-4437): each stop's per-row first / last / count entries in the stop-edges file, added, dropped or changed.
 * - Sizes: the route files' and the stop-edges files' bytes, raw and gzip, base against change, overall and the three agencies
 *   that grew most, so the map download can be checked as unchanged and the new file's weight read.
 * - Release gate: each agency's dry-run verdict (processed, refused, failed) and its red and yellow flags.
 *
 * Run:
 *   npx tsx scripts/audit/compare-dry-runs.ts --base=<dir> --change=<dir> [--base-src=<base checkout>] [--target=slug,slug] [--out=<file.md>] [--json=<file.json>] [--feed-change=<feed>,<feed>] [--allow-timetable-mismatch]
 * It stops when the two sides read different timetables for any agency (CIV-7280), unless told to go on. --feed-change names the
 * feeds that differ on purpose (<slug>, or <slug>--supplemental-<n>): only those may, and the summary lists them (CIV-7462).
 * --base-src: the base commit's checkout, whose map colour, overlay and stop-card code reads the base side; without it this
 * checkout's reads both, and the summary says a change to that code itself won't show.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { diffSummaries, routeRowKey, runDateCheck, sideRunDate, type Summary } from './diff-period-figures.js';
import { compareInParts, writePart, type AgencyCompared } from './compareParts.js';
import { loadMapColourCode, OWN_MAP_COLOURS, rowColourChanges, type MapColourCode } from './mapColourDiffs.js';
import { normalizeAgencyCollection } from './normalize-agency-json.js';
import { diffOverlays, loadOverlayFn, overlayShapes, type OverlayFn } from './overlayDiffs.js';
import { emptyCounts, mergeCounts, routeDayCountLines, sideCounts } from './routeDayCounts.js';
import { marksVerdict, marksVersionOf, overstatedMarks } from './savedMarksCheck.js';
import { diffStopCards, loadStopCardCode, stopCardRows, type StopCardCode } from './stopCardDiffs.js';
import { NOT_ON_SITE_REASON } from '../../pipeline/reprocessArgs.js';
import { ALLOW_TIMETABLE_MISMATCH, intendedFeeds, intendedNote, timetableCheck, type TimetableReport } from '../../pipeline/timetablesUsed.js';
import type { AgencyStopEdges } from '../../shared/stopEdges.js';

export const EXAMPLES_PER_KIND = 20;

export type Kind = 'headways' | 'map colours' | 'map overlays' | 'trip counts' | 'night values' | 'stop figures' | 'shared stretch lines' | 'card rows' | 'stop cards' | 'stop directions' | 'stop edges' | 'release gate';
export const KINDS: Kind[] = ['headways', 'map colours', 'map overlays', 'trip counts', 'night values', 'stop figures', 'shared stretch lines', 'card rows', 'stop cards', 'stop directions', 'stop edges', 'release gate'];

export interface Diff {
  kind: Kind;
  slug: string;
  /** Route, day and direction, or the agency's gate check. */
  where: string;
  what: string;
  base: string;
  change: string;
}

type Props = Record<string, unknown>;
type Feature = { properties?: Props | null };

/** The same row key diff-period-figures.ts uses (routeRowKey), so both read rows alike. */
export function featureRows(features: readonly Feature[]): Map<string, Props> {
  const rows = new Map<string, Props>();
  for (const { properties: p } of features) {
    if (!p || p.routeId == null || p.stopId != null) continue;
    const base = routeRowKey(p);
    let key = base;
    for (let n = 2; rows.has(key); n++) key = `${base} #${n}`;
    rows.set(key, p);
  }
  return rows;
}

const show = (v: unknown): string => (v == null || v === '' ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const rowName = (p: Props) => `${p.routeShortName || p.routeLongName || p.routeId} ${p.day ?? ''} dir ${p.directionId ?? ''} to ${p.headsign ?? ''}`.trim();

const NIGHT_FIELDS = ['nightService', 'nightService30', 'nightService60', 'nightService90'] as const;
const STOP_FIELDS = [['stopHeadways', 'stop figure'], ['stopTiers', 'stop tier'], ['stopPeriodHeadways', 'stop period figures']] as const;
/** The fields the kinds above read off a row; card rows names every other field that changed. */
const ROW_KIND_FIELDS = new Set<string>(['cardMarksVersion', 'departuresInDay', ...NIGHT_FIELDS, 'directionReading', ...STOP_FIELDS.map(([f]) => f)]);

const directionOf = (p: Props) => JSON.stringify([p.routeId, p.day, p.directionId ?? '']);

/**
 * CIV-6782: a stop's figure is read over the whole direction and stamped on each row that stops there. A row with no headline
 * of its own only repeats it, so the line names the direction's row that has one and the same value at the stop.
 */
function stopFigureRow(p: Props, siblings: readonly Props[], field: string, stop: string): Props {
  if (p.headway != null) return p;
  const at = (r: Props) => JSON.stringify((r[field] as Record<string, unknown> | undefined)?.[stop] ?? null);
  const own = at(p);
  return siblings.find(s => s.headway != null && at(s) === own) ?? p;
}

/** One agency's route rows, base against change: map colours, trip counts, night values and stop figures. */
export function diffAgencyRows(slug: string, base: readonly Feature[], change: readonly Feature[], colours: { base: MapColourCode; change: MapColourCode } = { base: OWN_MAP_COLOURS, change: OWN_MAP_COLOURS }): Diff[] {
  const out: Diff[] = [];
  const b = featureRows(base);
  const c = featureRows(change);
  const [baseRows, changeRows] = [b, c].map(rows => Map.groupBy(rows.values(), directionOf));
  const seenStops = new Set<string>();
  const seenLines = new Set<string>();
  for (const [key, cp] of c) {
    const bp = b.get(key);
    if (!bp) { out.push({ kind: 'map colours', slug, where: rowName(cp), what: 'row', base: 'none', change: `tier ${show(cp.tier)}` }); continue; }
    const where = rowName(cp);
    for (const m of rowColourChanges(bp, cp, colours)) out.push({ kind: 'map colours', slug, where, what: m.period, base: m.base, change: m.change });
    if (bp.departuresInDay !== cp.departuresInDay) out.push({ kind: 'trip counts', slug, where, what: 'departures in the day', base: show(bp.departuresInDay), change: show(cp.departuresInDay) });
    for (const f of NIGHT_FIELDS) if (bp[f] !== cp[f]) out.push({ kind: 'night values', slug, where, what: f, base: show(bp[f]), change: show(cp[f]) });
    for (const [field, what] of STOP_FIELDS) {
      const bs = (bp[field] ?? {}) as Record<string, unknown>;
      const cs = (cp[field] ?? {}) as Record<string, unknown>;
      for (const stop of new Set([...Object.keys(bs), ...Object.keys(cs)])) {
        if (JSON.stringify(bs[stop] ?? null) !== JSON.stringify(cs[stop] ?? null)) {
          const [own, rows] = cs[stop] != null ? [cp, changeRows] : [bp, baseRows];
          const named = stopFigureRow(own, rows.get(directionOf(own)) ?? [], field, stop);
          const diff: Diff = { kind: 'stop figures', slug, where: `${named === own ? where : rowName(named)}, stop ${stop}`, what, base: show(bs[stop]), change: show(cs[stop]) };
          const once = JSON.stringify([diff.where, what, diff.base, diff.change]);
          if (named !== own && seenStops.has(once)) continue;
          seenStops.add(once);
          out.push(diff);
        }
      }
    }
    // CIV-7034: a changed Shared stretch line is its own kind, period by period: under card rows, 45 of them sat behind 10,594 stretchMeta changes.
    const [bl, cl] = [bp, cp].map(p => (p.directionReading ?? {}) as Record<string, unknown>);
    for (const period of new Set([...Object.keys(bl), ...Object.keys(cl)])) {
      const line = [directionOf(cp), period, show(bl[period]), show(cl[period])];
      if (line[2] === line[3] || seenLines.has(line.join('|'))) continue; // every row of the direction carries the same line: once is enough
      seenLines.add(line.join('|'));
      out.push({ kind: 'shared stretch lines', slug, where, what: period, base: line[2], change: line[3] });
    }
    const fields = [...new Set([...Object.keys(bp), ...Object.keys(cp)])]
      .filter(f => !ROW_KIND_FIELDS.has(f) && JSON.stringify(bp[f] ?? null) !== JSON.stringify(cp[f] ?? null)).sort();
    if (fields.length) {
      // Short values in full (stretchRole main → tail); a long one (pieceReadings, stretchMeta) only says it changed, as
      // its first 160 characters often read the same on both sides.
      const pick = (p: Props) => fields.map(f => { const v = show(p[f]); return v.length <= 40 ? `${f} ${v}` : `${f} (changed)`; }).join('; ');
      out.push({ kind: 'card rows', slug, where, what: fields.join(', '), base: pick(bp), change: pick(cp) });
    }
  }
  for (const [key, bp] of b) if (!c.has(key)) out.push({ kind: 'map colours', slug, where: rowName(bp), what: 'row', base: `tier ${show(bp.tier)}`, change: 'none' });
  return out;
}

export interface StopsMetaLike { stops?: Array<{ id: string; name?: string; direction?: string }> }
const STOPS_META_SUFFIX = '-stops-meta.json';
const STOP_EDGES_SUFFIX = '-stop-edges.json';
// CIV-5556: the beta section colours' file and the combined stretches file (CIV-1092), compared by content and size.
const SECTIONS_SUFFIX = '-sections.json';
const STRETCHES_SUFFIX = '-stretches.json';
/**
 * CIV-6531: the report's names for those two files say what each holds. "Stretches files: 0 changed" was read as "no card
 * Shared stretch row changed" (CIV-6520's dry run 50737197317), but the stretches file holds only the map's "Combine shared
 * stretches" lines; card rows are in the route files and counted under 'card rows'.
 */
export const SECTIONS_FILES_LABEL = 'Section colour files (beta map, <slug>-sections.json)';
export const STRETCHES_FILES_LABEL = 'Combined-stretch map files (<slug>-stretches.json; card Shared stretch rows are counted under card rows)';

/** CIV-4437: the stop-edges file as published (shared/stopEdges.ts): stop id -> row key -> period -> [first, last, count]. */
// CIV-5413: a row's entries are [first, last, count] per period, plus ownEdge (CIV-5390), an object of period edges.
export interface StopEdgesLike { edges?: Record<string, Record<string, Record<string, unknown>>> }

/** One line per stop whose edges entries (row, period) were added, dropped or changed; the example names how many. */
export function diffStopEdges(slug: string, base: StopEdgesLike, change: StopEdgesLike): Diff[] {
  const out: Diff[] = [];
  const a = base.edges ?? {};
  const b = change.edges ?? {};
  for (const stopId of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    let added = 0, dropped = 0, changed = 0;
    const rows = new Set([...Object.keys(a[stopId] ?? {}), ...Object.keys(b[stopId] ?? {})]);
    for (const row of rows) {
      const x = a[stopId]?.[row] ?? {};
      const y = b[stopId]?.[row] ?? {};
      for (const period of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (x[period] == null) added++;
        else if (y[period] == null) dropped++;
        else if (JSON.stringify(x[period]) !== JSON.stringify(y[period])) changed++;
      }
    }
    if (added + dropped + changed === 0) continue;
    const parts = [added && `${added} added`, dropped && `${dropped} dropped`, changed && `${changed} changed`].filter(Boolean).join(', ');
    out.push({ kind: 'stop edges', slug, where: `stop ${stopId}`, what: 'entries', base: `${Object.values(a[stopId] ?? {}).reduce((s, r) => s + Object.keys(r).length, 0)}`, change: `${Object.values(b[stopId] ?? {}).reduce((s, r) => s + Object.keys(r).length, 0)} (${parts})` });
  }
  return out;
}

const gzipBytes = (path: string) => gzipSync(readFileSync(path), { level: 6 }).length;
const pct = (from: number, to: number) => (from === 0 ? (to === 0 ? '0%' : 'new') : `${to >= from ? '+' : ''}${(((to - from) / from) * 100).toFixed(1)}%`);

/** Bytes, raw and gzip, of one kind of file on both sides: overall and the three agencies that grew most in gzip. */
export function sizeLines(label: string, base: Map<string, string>, change: Map<string, string>): string[] {
  const slugs = [...change.keys()].filter(s => base.has(s));
  if (slugs.length === 0) return [];
  const rows = slugs.map(slug => ({ slug, b: [statSync(base.get(slug)!).size, gzipBytes(base.get(slug)!)], c: [statSync(change.get(slug)!).size, gzipBytes(change.get(slug)!)] }));
  const sum = (i: 0 | 1, side: 'b' | 'c') => rows.reduce((s, r) => s + r[side][i], 0);
  const out = [`${label}: raw ${sum(0, 'b')} -> ${sum(0, 'c')} bytes (${pct(sum(0, 'b'), sum(0, 'c'))}), gzip ${sum(1, 'b')} -> ${sum(1, 'c')} (${pct(sum(1, 'b'), sum(1, 'c'))}), ${slugs.length} agencies.`];
  for (const r of [...rows].sort((x, y) => (y.c[1] - y.b[1]) - (x.c[1] - x.b[1])).slice(0, 3)) {
    if (r.c[0] !== r.b[0]) out.push(`  ${r.slug}: raw ${pct(r.b[0], r.c[0])}, gzip ${pct(r.b[1], r.c[1])}`);
  }
  return out;
}

/** CIV-4357: one agency's stop direction tags, base against change: a tag added, dropped or flipped. */
export function diffStopDirections(slug: string, base: StopsMetaLike, change: StopsMetaLike): Diff[] {
  const tags = (f: StopsMetaLike) => new Map((f.stops ?? []).map(s => [s.id, s]));
  const b = tags(base);
  const c = tags(change);
  const out: Diff[] = [];
  for (const id of new Set([...b.keys(), ...c.keys()])) {
    const bs = b.get(id);
    const cs = c.get(id);
    if (!bs || !cs || bs.direction === cs.direction) continue;
    const what = bs.direction == null ? 'tag added' : cs.direction == null ? 'tag dropped' : 'tag flipped';
    out.push({ kind: 'stop directions', slug, where: `stop ${id}${cs.name ? ` (${cs.name})` : ''}`, what, base: bs.direction ?? '-', change: cs.direction ?? '-' });
  }
  return out;
}

export interface GateReport { agencies?: Array<{ slug: string; status?: string; reason?: string }> }
export interface GateFlagRow { slug: string; flag: string; level: string; message?: string }

/** Each agency's dry-run verdict and its gate flags, base against change. */
export function diffGate(base: { report: GateReport | null; flags: GateFlagRow[] }, change: { report: GateReport | null; flags: GateFlagRow[] }): Diff[] {
  const out: Diff[] = [];
  const verdicts = (r: GateReport | null) => new Map((r?.agencies ?? []).map(a => [a.slug, a]));
  const bv = verdicts(base.report);
  const cv = verdicts(change.report);
  for (const slug of new Set([...bv.keys(), ...cv.keys()])) {
    const x = bv.get(slug);
    const y = cv.get(slug);
    if ((x?.status ?? null) !== (y?.status ?? null)) {
      out.push({ kind: 'release gate', slug, where: 'dry-run verdict', what: 'status', base: x ? `${x.status}${x.reason ? `: ${x.reason}` : ''}` : 'none', change: y ? `${y.status}${y.reason ? `: ${y.reason}` : ''}` : 'none' });
    }
  }
  const flags = (list: GateFlagRow[]) => new Map(list.map(f => [`${f.slug}\u0000${f.flag}`, f]));
  const bf = flags(base.flags);
  const cf = flags(change.flags);
  for (const key of new Set([...bf.keys(), ...cf.keys()])) {
    const x = bf.get(key);
    const y = cf.get(key);
    if ((x?.level ?? null) === (y?.level ?? null)) continue;
    const f = (y ?? x)!;
    out.push({ kind: 'release gate', slug: f.slug, where: `gate flag ${f.flag}`, what: 'level', base: x ? `${x.level}: ${x.message ?? ''}`.trim() : 'none', change: y ? `${y.level}: ${y.message ?? ''}`.trim() : 'none' });
  }
  return out;
}

export interface TripsSummaryLike { rows?: Array<{ slug: string; trips: number }> }

/** Each agency's trips file, base against change. */
export function diffTripsFiles(base: TripsSummaryLike | null, change: TripsSummaryLike | null): Diff[] {
  const b = new Map((base?.rows ?? []).map(r => [r.slug, r.trips]));
  const c = new Map((change?.rows ?? []).map(r => [r.slug, r.trips]));
  const out: Diff[] = [];
  for (const slug of new Set([...b.keys(), ...c.keys()])) {
    if (b.get(slug) !== c.get(slug)) out.push({ kind: 'trip counts', slug, where: 'trips file', what: 'trips', base: show(b.get(slug)), change: show(c.get(slug)) });
  }
  return out;
}

const cell = (s: string) => s.replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 160);

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The examples for one kind: agencies outside the target first (the changes nobody asked for), taking one row from
 * each agency in turn, so a single agency with thousands of changes doesn't fill all 20.
 */
function examples(sel: readonly Diff[], target: ReadonlySet<string>): Diff[] {
  const bySlug = new Map<string, Diff[]>();
  for (const d of sel) (bySlug.get(d.slug) ?? bySlug.set(d.slug, []).get(d.slug)!).push(d);
  const slugs = [...bySlug.keys()].sort((x, y) => Number(target.has(x)) - Number(target.has(y)) || x.localeCompare(y));
  const out: Diff[] = [];
  for (const group of [slugs.filter(s => !target.has(s)), slugs.filter(s => target.has(s))]) {
    for (let i = 0; out.length < EXAMPLES_PER_KIND && group.some(s => bySlug.get(s)!.length > i); i++) {
      for (const s of group) {
        const d = bySlug.get(s)![i];
        if (d && out.length < EXAMPLES_PER_KIND) out.push(d);
      }
    }
  }
  return out;
}

/**
 * Shown first when no agency file was on both sides: headways, colours, trips, night values and stops were then not
 * compared at all, so "0 changed" would read as a clean change (CIV-3974's runs, compared with the report artifact only).
 */
export const EMPTY_WARNING = 'Warning: 0 agencies compared. One or both sides had no agency JSON (the rebuild-all-agency-json artifact), so route rows, colours, trips, night values and stops were not compared; "0 changed" here does not mean nothing changed.';

/** How many card-row changes name each field (a row's `what` lists its changed fields), most first. */
export function cardRowFieldCounts(diffs: readonly Diff[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const d of diffs) if (d.kind === 'card rows') for (const f of d.what.split(', ')) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** An agency the site shows that the run didn't compare, with why. */
export interface LeftOut { slug: string; reason: string }
const NO_FILE = 'no agency file on one side';

/** CIV-7101: every agency either side tried that isn't on both, from the runs' own reports. Agencies the site doesn't show aren't counted. */
export function leftOutAgencies(base: GateReport | null, change: GateReport | null, compared: ReadonlySet<string>): LeftOut[] {
  const out = new Map<string, string>();
  for (const a of [...change?.agencies ?? [], ...base?.agencies ?? []]) {
    if (compared.has(a.slug) || a.reason === NOT_ON_SITE_REASON) continue;
    // The side that didn't build it says why; one built on both but with a file missing has no reason of its own.
    if (a.status !== 'processed') { if (!out.has(a.slug) || out.get(a.slug) === NO_FILE) out.set(a.slug, a.reason ?? a.status ?? NO_FILE); }
    else if (!out.has(a.slug)) out.set(a.slug, NO_FILE);
  }
  return [...out].map(([slug, reason]) => ({ slug, reason })).sort((a, b) => a.slug.localeCompare(b.slug));
}

/** The report's first line when agencies are missing: how many, then each by name under its reason (dates taken out, so one reason is one group). */
export function leftOutLine(leftOut: readonly LeftOut[], compared: number): string {
  const groups = new Map<string, string[]>();
  for (const { slug, reason } of leftOut) {
    const short = reason.startsWith('release diff gate: ')
      ? `held by the release gate (${[...new Set([...reason.matchAll(/--allow \S+?:([a-z-]+) after review/g)].map(m => m[1]))].join(', ') || 'no flag named'})`
      : reason.replace(/\(?\b\d{8}\b\)?/g, '').replace(/gtfs\/archive\/\S+/g, 'zip').replace(/\s+([,;)]|$)/g, '$1').replace(/\s{2,}/g, ' ').trim();
    groups.set(short, [...(groups.get(short) ?? []), slug]);
  }
  const list = [...groups].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).map(([reason, slugs]) => `${reason} (${slugs.length}): ${slugs.join(', ')}`);
  return `**Not every agency: ${compared} of ${compared + leftOut.length} compared, ${leftOut.length} left out.** ${list.join('. ')}.`;
}

/** The summary: agencies changed outside the target first, then counts by kind, then up to 20 examples of each. */
export function renderSummary(diffs: readonly Diff[], opts: { header?: string; target?: readonly string[]; compared: number; leftOut?: readonly LeftOut[]; notes?: readonly string[]; sizes?: readonly string[]; counts?: readonly string[] }): string {
  const target = new Set(opts.target ?? []);
  const agencies = [...new Set(diffs.map(d => d.slug))].sort();
  const outside = agencies.filter(s => !target.has(s));
  const inside = agencies.filter(s => target.has(s));
  const lines: string[] = ['## Change against its base on main', ''];
  // CIV-7099: the base, and any other item's work the change carries.
  if (opts.header) lines.push(`**${opts.header}**`, '');
  if (opts.leftOut?.length) lines.push(leftOutLine(opts.leftOut, opts.compared), '');
  if (opts.compared === 0) lines.push(`> **${EMPTY_WARNING}**`, '');
  lines.push(target.size
    ? `**${n(outside.length, 'agency', 'agencies')} changed outside the target** (${[...target].sort().join(', ')}); ${inside.length} of ${target.size} target ${target.size === 1 ? 'agency' : 'agencies'} changed. ${n(opts.compared, 'agency', 'agencies')} compared.`
    : `**${n(agencies.length, 'agency', 'agencies')} changed** (no target named). ${n(opts.compared, 'agency', 'agencies')} compared.`);
  if (target.size && outside.length) lines.push('', `Outside the target: ${outside.join(', ')}`);
  for (const note of opts.notes ?? []) lines.push('', note);
  // CIV-6432: infrequent flips, filter levels, History joins and leaves, and all-day figures better than every part of the day.
  if (opts.counts?.length) lines.push('', '### All-day figures, filters and History (CIV-6432)', '', ...opts.counts);
  if (opts.sizes?.length) lines.push('', '### Sizes (CIV-4437)', '', ...opts.sizes.map(l => (l.startsWith('  ') ? `- ${l.trim()}` : `**${l}**`)));
  lines.push('', '| Kind | Agencies | Changes |', '|---|---|---|');
  for (const kind of KINDS) {
    const sel = diffs.filter(d => d.kind === kind);
    lines.push(`| ${kind} | ${new Set(sel.map(d => d.slug)).size} | ${sel.length} |`);
  }
  for (const kind of KINDS) {
    const sel = diffs.filter(d => d.kind === kind);
    if (!sel.length) continue;
    const ordered = examples(sel, target);
    lines.push('', `### ${kind[0].toUpperCase()}${kind.slice(1)}: ${n(sel.length, 'change', 'changes')} in ${n(new Set(sel.map(d => d.slug)).size, 'agency', 'agencies')}${sel.length > EXAMPLES_PER_KIND ? ` (${EXAMPLES_PER_KIND} examples)` : ''}`, '');
    // CIV-3943: every changed card-row field with its row count, so the examples aren't the only view of thousands of rows.
    if (kind === 'card rows') lines.push(`Fields: ${cardRowFieldCounts(sel).map(([f, c]) => `${f} ${c}`).join(', ')}`, '');
    lines.push('| Agency | Where | What | Base | Change |', '|---|---|---|---|---|');
    for (const d of ordered.slice(0, EXAMPLES_PER_KIND)) lines.push(`| ${d.slug}${target.has(d.slug) ? ' (target)' : ''} | ${cell(d.where)} | ${cell(d.what)} | ${cell(d.base)} | ${cell(d.change)} |`);
  }
  return `${lines.join('\n')}\n`;
}

/** Every file under dir (artifact downloads nest by the uploaded paths). */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const readJson = <T>(path: string | undefined): T | null => (path ? JSON.parse(readFileSync(path, 'utf8')) as T : null);
const NOT_AGENCY = new Set(['report.json', 'period-figures.json', 'trips-summary.json', 'build-settings.json']);

export interface Side {
  dir: string;
  agencies: Map<string, string>;
  /** CIV-4357: <slug>-stops-meta.json files, by slug. */
  stopsMeta: Map<string, string>;
  /** CIV-4437: <slug>-stop-edges.json files, by slug. */
  stopEdges: Map<string, string>;
  /** CIV-5556: <slug>-sections.json and <slug>-stretches.json files, by slug. */
  sections: Map<string, string>;
  stretches: Map<string, string>;
  periodFigures: Summary | null;
  tripsSummary: TripsSummaryLike | null;
  report: GateReport | null;
  flags: GateFlagRow[];
  settingsDir: string | null;
}

export function readSide(dir: string): Side {
  const files = walk(dir);
  // The report artifact also holds mcp-release/report.json: the reprocess's own files come first.
  const named = (name: string) => files.find(f => basename(f) === name && f.includes('/derived-reprocess/')) ?? files.find(f => basename(f) === name && !f.includes('/mcp-release/'));
  const agencies = new Map<string, string>();
  const stopsMeta = new Map<string, string>();
  const stopEdges = new Map<string, string>();
  const sections = new Map<string, string>();
  const stretches = new Map<string, string>();
  for (const f of files) {
    const name = basename(f);
    if (name.endsWith(SECTIONS_SUFFIX)) { sections.set(name.slice(0, -SECTIONS_SUFFIX.length), f); continue; }
    if (name.endsWith(STRETCHES_SUFFIX)) { stretches.set(name.slice(0, -STRETCHES_SUFFIX.length), f); continue; }
    if (name.endsWith(STOP_EDGES_SUFFIX)) { stopEdges.set(name.slice(0, -STOP_EDGES_SUFFIX.length), f); continue; }
    if (name.endsWith(STOPS_META_SUFFIX)) { stopsMeta.set(name.slice(0, -STOPS_META_SUFFIX.length), f); continue; }
    // The agency JSON artifact holds <slug>.json only; gate files sit in a release-diff folder.
    if (!name.endsWith('.json') || NOT_AGENCY.has(name) || f.includes('/release-diff/')) continue;
    agencies.set(name.slice(0, -'.json'.length), f);
  }
  const settings = named('build-settings.json');
  return {
    dir,
    agencies,
    stopsMeta,
    stopEdges,
    sections,
    stretches,
    periodFigures: readJson<Summary>(named('period-figures.json')),
    tripsSummary: readJson<TripsSummaryLike>(named('trips-summary.json')),
    report: readJson<GateReport>(named('report.json')),
    flags: files.filter(f => f.includes('/release-diff/') && f.endsWith('.json')).flatMap(f => readJson<{ flags?: GateFlagRow[] }>(f)?.flags ?? []),
    settingsDir: settings ? resolve(settings, '..') : null,
  };
}

/** Push without spreading: one agency can have hundreds of thousands of stop changes, past the call stack's argument limit. */
function append<T>(to: T[], list: readonly T[]): void {
  for (const x of list) to.push(x);
}

/** The map colours count in words: lines times parts of the day, and the routes they are on. */
export function mapColourNote(diffs: readonly Diff[]): string {
  const sel = diffs.filter(d => d.kind === 'map colours' && d.what !== 'row');
  const routes = new Set(sel.map(d => `${d.slug}|${d.where.split(/ (?:Weekday|Saturday|Sunday)? ?dir /)[0]}`));
  return `Map colours (the map's own rule, whole day and each part of the day): ${n(sel.length, 'line colour', 'line colours')} changed on ${n(routes.size, 'route', 'routes')} at ${n(new Set(sel.map(d => d.slug)).size, 'agency', 'agencies')}.`;
}

type Overlays = { base: OverlayFn; change: OverlayFn; sameCode?: boolean };
type StopCards = { base: StopCardCode; change: StopCardCode; sameCode?: boolean };
type Colours = { base: MapColourCode; change: MapColourCode; sameCode?: boolean };

/**
 * CIV-4240: rows as loaded (load-time stamps such as CIV-3748's steady figures included). Each side normally stamps
 * its own files with its own code before upload; a file that wasn't (a side built before CIV-4240) is stamped here
 * with this checkout's code, which can't show a change to the stamps themselves, so the summary says so.
 */
function readAgency(path: string): { fc: { features?: Feature[] }; stamped: boolean } {
  const fc = JSON.parse(readFileSync(path, 'utf8')) as { features?: Feature[] };
  return { fc, stamped: Boolean(normalizeAgencyCollection(fc as Parameters<typeof normalizeAgencyCollection>[0])) };
}

/** Everything read from one agency's route file on both sides. It needs no other agency, so it can run in a part of its own (CIV-7191). */
export function compareAgencySides(slug: string, base: Side, change: Side, overlays?: Overlays, stopCards?: StopCards, colours?: Colours, marksBase?: number | null): AgencyCompared<Diff> {
  const { fc: b, stamped: baseStamped } = readAgency(base.agencies.get(slug)!);
  const { fc: c, stamped: changeStamped } = readAgency(change.agencies.get(slug)!);
  const out: AgencyCompared<Diff> = {
    slug,
    diffs: diffAgencyRows(slug, b.features ?? [], c.features ?? [], colours),
    counts: { base: sideCounts(slug, b.features ?? []), change: sideCounts(slug, c.features ?? []) },
    stamped: [...(baseStamped ? ['base' as const] : []), ...(changeStamped ? ['change' as const] : [])],
    stopCardRows: 0,
    stopCardFailed: false,
    overlayFailed: false,
    overstated: [],
  };
  if (stopCards) {
    try {
      const edges = (side: Side) => readJson<AgencyStopEdges>(side.stopEdges.get(slug)) ?? null;
      const found = diffStopCards(slug, stopCardRows(stopCards.base, slug, (b.features ?? []) as never, edges(base)), stopCardRows(stopCards.change, slug, (c.features ?? []) as never, edges(change)));
      append(out.diffs, found.diffs);
      out.stopCardRows = found.rows;
    } catch {
      out.stopCardFailed = true;
    }
  }
  if (overlays) {
    try {
      // The app adds the agency's slug as it loads a file; what the map draws can depend on it (CIV-7670's Pink Line).
      const geo = (fc: typeof b) => ({ type: 'FeatureCollection', features: (fc.features ?? []).map(f => ({ ...f, properties: { ...f.properties, agencySlug: slug } })) }) as unknown as GeoJSON.FeatureCollection;
      append(out.diffs, diffOverlays(slug, overlayShapes(overlays.base, slug, geo(b)), overlayShapes(overlays.change, slug, geo(c))));
    } catch {
      out.overlayFailed = true;
    }
  }
  // Last, since it changes the base's rows.
  if (marksBase != null) out.overstated = overstatedMarks(slug, b.features ?? []);
  return out;
}

/** The agencies with a route file on both sides, each with the size of the two files. */
export function comparedAgencies(base: Side, change: Side): Map<string, number> {
  return new Map([...change.agencies].filter(([slug]) => base.agencies.has(slug)).sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([slug, file]) => [slug, statSync(file).size + statSync(base.agencies.get(slug)!).size]));
}

export function compareSides(base: Side, change: Side, overlays?: Overlays, stopCards?: StopCards, colours?: Colours, inParts?: ReadonlyMap<string, AgencyCompared<Diff>>, marksBase?: number | null): { diffs: Diff[]; compared: number; leftOut: LeftOut[]; notes: string[]; sizes: string[]; counts: string[]; overstated: string[] } {
  const notes: string[] = [];
  const diffs: Diff[] = [];
  if (base.periodFigures && change.periodFigures) {
    for (const c of diffSummaries(base.periodFigures, change.periodFigures).changes) {
      diffs.push({ kind: 'headways', slug: c.slug, where: `${c.route} ${c.day} ${c.direction}`, what: `${c.what}, ${c.period}`, base: `${show(c.before)}${c.beforeWords ? ` (${c.beforeWords})` : ''}`, change: `${show(c.after)}${c.afterWords ? ` (${c.afterWords})` : ''}` });
    }
  } else notes.push('Headways: one side has no period-figures.json, so headways were not compared.');
  const both = [...change.agencies.keys()].filter(slug => base.agencies.has(slug)).sort();
  const oneSide = [...new Set([...base.agencies.keys(), ...change.agencies.keys()])].filter(s => !base.agencies.has(s) || !change.agencies.has(s)).sort();
  if (oneSide.length) notes.push(`Agency files on one side only (not compared): ${oneSide.join(', ')}.`);
  const stampedHere = { base: 0, change: 0 };
  const overlayFailed: string[] = [];
  const stopCardFailed: string[] = [];
  let stopCardRowsChanged = 0;
  const overstated: string[] = [];
  const counts = { base: emptyCounts(), change: emptyCounts() };
  // CIV-6432: an agency on one side only still counts toward that side's History and filter figures.
  for (const slug of oneSide) {
    const side = base.agencies.has(slug) ? 'base' : 'change';
    const { fc, stamped } = readAgency((side === 'base' ? base : change).agencies.get(slug)!);
    if (stamped) stampedHere[side]++;
    mergeCounts(counts[side], sideCounts(slug, fc.features ?? []));
  }
  for (const slug of both) {
    const found = inParts?.get(slug) ?? compareAgencySides(slug, base, change, overlays, stopCards, colours, marksBase);
    append(diffs, found.diffs);
    append(overstated, found.overstated);
    mergeCounts(counts.base, found.counts.base);
    mergeCounts(counts.change, found.counts.change);
    for (const side of found.stamped) stampedHere[side]++;
    stopCardRowsChanged += found.stopCardRows;
    if (found.stopCardFailed) stopCardFailed.push(slug);
    if (found.overlayFailed) overlayFailed.push(slug);
  }
  notes.push(mapColourNote(diffs));
  if (!colours || colours.sameCode) notes.push('Map colours: both sides read with this checkout\'s code (no --base-src), so a change to the colour rule itself does not show.');
  if (!overlays) notes.push('Map overlays: not compared (no overlay code given).');
  else if (overlays.sameCode) notes.push('Map overlays: both sides drawn with this checkout\'s code (no --base-src), so a change to the overlay code itself does not show.');
  if (!stopCards) notes.push('Stop cards: not compared (no stop-card code given).');
  else {
    notes.push(`Stop cards: ${n(stopCardRowsChanged, 'stop row', 'stop rows')} changed, on every stop's card as a person opens it (CIV-7684: a station's line counts once on each of its platforms' cards, so totals are higher than in reports from before December 30, 2026; each change below groups a route, day, period and destination).`);
    if (stopCards.sameCode) notes.push('Stop cards: both sides built with this checkout\'s code (no --base-src), so a change to the stop-card code itself does not show.');
  }
  if (stopCardFailed.length) notes.push(`**Warning:** stop cards could not be built for ${stopCardFailed.join(', ')}.`);
  if (overlayFailed.length) notes.push(`**Warning:** map overlays could not be drawn for ${overlayFailed.join(', ')}.`);
  for (const side of ['base', 'change'] as const) {
    if (stampedHere[side]) notes.push(`**Warning:** ${n(stampedHere[side], 'agency file', 'agency files')} on the ${side} side came unstamped (built before CIV-4240), so this compare stamped them with its own code: a change to load-time stamps (worst direction, steady row figures) does not show for them.`);
  }
  const metaBoth = [...change.stopsMeta.keys()].filter(slug => base.stopsMeta.has(slug)).sort();
  if (metaBoth.length === 0) notes.push('Stop directions: one side has no stops-meta files (a side built before CIV-4357), so stop direction tags were not compared.');
  for (const slug of metaBoth) {
    append(diffs, diffStopDirections(slug, readJson<StopsMetaLike>(base.stopsMeta.get(slug))!, readJson<StopsMetaLike>(change.stopsMeta.get(slug))!));
  }
  // CIV-4437: the stop-edges files, a side without them (built before) is only noted when the other side has them.
  const edgesBoth = [...change.stopEdges.keys()].filter(slug => base.stopEdges.has(slug)).sort();
  if (edgesBoth.length === 0 && (base.stopEdges.size > 0 || change.stopEdges.size > 0)) notes.push('Stop edges: only one side has stop-edges files, so their content was not compared.');
  for (const slug of edgesBoth) {
    append(diffs, diffStopEdges(slug, readJson<StopEdgesLike>(base.stopEdges.get(slug))!, readJson<StopEdgesLike>(change.stopEdges.get(slug))!));
  }
  // CIV-5556: the sections and stretches files: how many agencies' files changed, named, and their sizes.
  for (const [label, b, c] of [[SECTIONS_FILES_LABEL, base.sections, change.sections], [STRETCHES_FILES_LABEL, base.stretches, change.stretches]] as const) notes.push(...fileChangeNotes(label, b, c));
  const sizes = [...sizeLines('Route files (the map download)', base.agencies, change.agencies), ...sizeLines('Stop-edges files (fetched when a stop card opens)', base.stopEdges, change.stopEdges),
    ...sizeLines(SECTIONS_FILES_LABEL, base.sections, change.sections), ...sizeLines(STRETCHES_FILES_LABEL, base.stretches, change.stretches)];
  append(diffs, diffTripsFiles(base.tripsSummary, change.tripsSummary));
  append(diffs, diffGate(base, change));
  if (base.settingsDir && change.settingsDir) {
    const check = runDateCheck(sideRunDate(base.settingsDir), sideRunDate(change.settingsDir));
    if (check.error) notes.push(`**Warning:** ${check.error}`);
  }
  return { diffs, compared: both.length, leftOut: leftOutAgencies(base.report, change.report, new Set(both)), notes, sizes, counts: both.length || oneSide.length ? routeDayCountLines(counts.base, counts.change) : [], overstated };
}

/** CIV-5556: a file kind compared by content: how many agencies' files changed (the first named), and any on one side only. */
export function fileChangeNotes(label: string, base: ReadonlyMap<string, string>, change: ReadonlyMap<string, string>): string[] {
  if (base.size === 0 && change.size === 0) return [];
  const both = [...change.keys()].filter(slug => base.has(slug)).sort();
  const changed = both.filter(slug => readFileSync(base.get(slug)!, 'utf8') !== readFileSync(change.get(slug)!, 'utf8'));
  const oneSide = [...new Set([...base.keys(), ...change.keys()])].filter(slug => !(base.has(slug) && change.has(slug))).sort();
  return [
    `${label}: ${changed.length} of ${both.length} agencies changed${changed.length ? ` (${changed.slice(0, 8).join(', ')}${changed.length > 8 ? ', ...' : ''})` : ''}.`,
    ...(oneSide.length ? [`${label} on one side only: ${oneSide.slice(0, 8).join(', ')}${oneSide.length > 8 ? ', ...' : ''}.`] : []),
  ];
}

async function main(): Promise<void> {
  const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const baseDir = arg('base');
  const changeDir = arg('change');
  if (!baseDir || !changeDir) throw new Error('Usage: npx tsx scripts/audit/compare-dry-runs.ts --base=<dir> --change=<dir> [--base-src=<base checkout>] [--target=slug,slug] [--out=<file.md>] [--json=<file.json>] [--parts=<processes, 1 to 8>]');
  const sides = { base: readSide(resolve(baseDir)), change: readSide(resolve(changeDir)) };
  const timetables = timetableCheck(sides.base.report as TimetableReport | null, sides.change.report as TimetableReport | null, undefined, intendedFeeds(process.argv));
  if (timetables.error && !process.argv.includes(ALLOW_TIMETABLE_MISMATCH)) throw new Error(timetables.error);
  const target = (arg('target') ?? '').split(/[\s,]+/).filter(Boolean);
  const baseSrc = arg('base-src');
  const changeFn = await loadOverlayFn();
  const overlays = { base: baseSrc ? await loadOverlayFn(resolve(baseSrc)) : changeFn, change: changeFn, sameCode: !baseSrc };
  const changeCards = await loadStopCardCode();
  const stopCards = { base: baseSrc ? await loadStopCardCode(resolve(baseSrc)) : changeCards, change: changeCards, sameCode: !baseSrc };
  const colours = { base: await loadMapColourCode(baseSrc && resolve(baseSrc)), change: OWN_MAP_COLOURS, sameCode: !baseSrc };
  const { base, change } = sides;
  // Without the base's checkout there is no telling what its release saved.
  const marksBase = baseSrc ? marksVersionOf(resolve(baseSrc)) : null;
  const partOut = arg('part-out');
  if (partOut) {
    writePart(readFileSync(arg('part-slugs')!, 'utf8').split('\n').filter(Boolean), partOut, slug => compareAgencySides(slug, base, change, overlays, stopCards, colours, marksBase));
    return;
  }
  const parts = Number(arg('parts') ?? 1);
  if (!Number.isInteger(parts) || parts < 1 || parts > 8) throw new Error(`--parts must be 1 to 8, got: ${arg('parts')}`);
  const inParts = parts > 1 ? await compareInParts<Diff>(comparedAgencies(base, change), parts) : undefined;
  const { diffs, compared, leftOut, notes, sizes, counts, overstated } = compareSides(base, change, overlays, stopCards, colours, inParts, marksBase);
  const marks = marksVerdict(overstated, marksBase);
  notes.unshift(marks.note);
  const timetableNote = timetables.error ?? timetables.warning;
  if (timetableNote) notes.unshift(timetableNote);
  const feedNote = intendedNote(timetables.intended);
  if (feedNote) notes.unshift(feedNote);
  const summary = renderSummary(diffs, { header: arg('header'), target, compared, leftOut, notes, sizes, counts });
  const out = arg('out');
  const json = arg('json');
  if (out) writeFileSync(resolve(out), summary);
  if (json) writeFileSync(resolve(json), JSON.stringify({ target, compared, leftOut, notes, sizes, counts, diffs }));
  console.log(summary);
  // In a workflow, an annotation on the run page as well as the summary.
  if (leftOut.length && process.env.GITHUB_ACTIONS) console.log(`::warning title=Not every agency::${leftOutLine(leftOut, compared).replaceAll('**', '')}`);
  if (compared === 0 && process.env.GITHUB_ACTIONS) console.log(`::warning title=Dry-run compare::${EMPTY_WARNING}`);
  if (marks.fails) {
    if (process.env.GITHUB_ACTIONS) console.log('::error title=Saved card numbers::A steady number goes or gets longer: raise CARD_MARKS_VERSION. The rows are in the summary.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

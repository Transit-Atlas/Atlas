#!/usr/bin/env npx tsx
/**
 * Lists every route, direction, day and period whose map figure, steady flag or longest gap differs
 * between two runs of the pipeline over the same feeds: an old rule and a new one. Read-only: it
 * reads local files and writes only the report or summary named with --out. First used for CIV-1411
 * (a slow start read as "every N from <time>", ATLAS_SLOW_START_FROM).
 *
 * A side is a directory holding <slug>/<slug>.json (what `npm run process -- <zip> <slug> --dry-run`
 * writes under tmp/process-preview and `npm run reprocess-derived-artifacts` under
 * tmp/derived-reprocess), or a summary file written by --summary. The cloud dry run
 * (rebuild-release.yml) uploads a summary of every agency as period-figures.json, so two dry runs
 * compare without downloading any agency file.
 *
 * Compared, for every day type, direction and period: the route's filter figure, the direction's
 * filter figure (a figure going from none to a value, or the reverse, is a change), the row's steady
 * flag and its longest gap. A summary written before the last two were added compares the figures only. Card edges ("every 4 from 7:28", CIV-1411) and each stretch's own edge are compared as text.
 * The report starts with a summary (routes changed per agency, how many route figures got shorter or
 * longer, how many crossed 15 minutes or another tier boundary), then one line per change, by agency
 * and then by the size of the change.
 *
 * Run:
 *   npx tsx scripts/audit/diff-period-figures.ts --summary=<dir> --out=<file.json>
 *   npx tsx scripts/audit/diff-period-figures.ts --before=<dir or file.json> --after=<dir or file.json> [--out=<file.md>]
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MINUTES_PER_DAY } from '../../shared/rules/periods';
import { PERIOD_KEYS, PUBLIC_TIER_MAXES } from '../../shared/config.js';
import { publicTierIndex } from '../../shared/publicTierIndex.js';
import type { PeriodEdge } from '../../shared/periodEdge.js';
import { branchStretches, mainStretch, type WithStretches } from '../../shared/routeReadingFields.js';
import { rowTrips } from '../../shared/rowTrips.js';
import type { ShapeProperties } from '../../shared/cardTypes.js';
import { pipelineRunDateYmd } from '../../pipeline/pipelineTimeZone.js';
import { ALLOW_TIMETABLE_MISMATCH, intendedFeeds, intendedNote, timetableCheck, type TimetableReport } from '../../pipeline/timetablesUsed.js';

type Figures = Record<string, number | null | undefined>;
type Flags = Record<string, boolean | null | undefined>;
type Texts = Record<string, string | null | undefined>;
/** One drawn row: the route's and the direction's filter value per period (what the map and its filter read), and the row's own steady flag and longest gap (what its card reads). */
export type Row = {
  route: string; day: string; direction: string; routeFigure: Figures; directionFigure: Figures; steady?: Flags; longestGap?: Figures; edge?: Texts; stretchEdges?: Texts; headline?: Figures;
  /** CIV-3921: the row's part-period words per period (rowTrips' partPeriod, "every 45 min until 8:41 PM"), only where its headline has a number, so a headline line prints the words with the number instead of the bare number. */
  words?: Texts;
  /** CIV-2013: what the coverage study's rules read, so a dry run counts qualifying routes without a release: the trunk value, CIV-238's edge mask, and the chart-window readings (weekday rows). Not compared. */
  trunkFigure?: Figures; edgeWaitFail?: Figures; chartWindow?: { value: Figures; trunk: Figures; edgeWaitFail: Figures };
};
export type Summary = Record<string, Record<string, Row>>;

/**
 * CIV-4009: the one key both dry-run compares pair a route row by on each side: route, day, direction, headsign, and the
 * row's origin and branch labels (routeVariant "from X", routeBranch). Headsign alone paired two rows that share it
 * (RIPTA 20's origin rows, both to "Kennedy Plaza via Elmwood Ave") by their order, which reported stop figures lost
 * that were still there. Rows the labels still can't tell apart take #2, #3 in file order.
 */
export function routeRowKey(p: Record<string, unknown>, route: string = String(p.routeShortName || p.routeLongName || p.routeId || '')): string {
  // The labels join only where a row has them, so a row without them keeps the key it always had.
  const labels = [p.routeVariant, p.routeBranch].filter(v => v != null && v !== '');
  return [p.routeId ?? route, p.day ?? '', p.directionId ?? '', p.headsign ?? '', ...labels].join(' | ');
}

export function summarizeFeatures(features: ReadonlyArray<{ properties?: Record<string, unknown> | null }>): Record<string, Row> {
  const rows: Record<string, Row> = {};
  for (const { properties: p } of features) {
    // Every route row, with a route figure or without one: a row that gains or loses its figure is a change.
    if (!p || p.routeId == null || p.stopId != null) continue;
    const route = String(p.routeShortName || p.routeLongName || p.routeId || '');
    const base = routeRowKey(p, route);
    let key = base;
    for (let n = 2; rows[key]; n++) key = `${base} #${n}`;
    const words = rowWords(p);
    rows[key] = {
      route,
      day: String(p.day ?? ''),
      direction: `${p.directionId ?? ''} to ${p.headsign ?? ''}`,
      routeFigure: (p.routeFilterHeadwayByPeriod ?? {}) as Figures,
      directionFigure: (p.directionFilterHeadwayByPeriod ?? {}) as Figures,
      steady: (p.headwayByPeriodSustained ?? {}) as Flags,
      longestGap: (p.maxGapByPeriod ?? {}) as Figures,
      edge: edgeTexts(p.stretchPeriodEdge as EdgeMap | undefined),
      stretchEdges: stretchEdgeTexts({ main: mainStretch(p as Stretches), tails: branchStretches(p as Stretches) }),
      // The row's headline, the "every N min" its route card leads with (CIV-209): the all-day value and each period's.
      headline: { allDay: (p.headway ?? null) as number | null, ...((p.headwayByPeriod ?? {}) as Figures) },
      ...(Object.keys(words).length ? { words } : {}),
      ...(p.routeTrunkHeadwayByPeriod ? { trunkFigure: p.routeTrunkHeadwayByPeriod as Figures } : {}),
      ...(p.routeEdgeWaitFailByPeriod ? { edgeWaitFail: p.routeEdgeWaitFailByPeriod as Figures } : {}),
      ...(p.routeChartWindowHeadway ? { chartWindow: { value: p.routeChartWindowHeadway as Figures, trunk: (p.routeChartWindowTrunkHeadway ?? {}) as Figures, edgeWaitFail: (p.routeChartWindowEdgeWaitFail ?? {}) as Figures } } : {}),
    };
  }
  return rows;
}

type Edge = PeriodEdge & { stretch?: 'main' | number };
type EdgeMap = Partial<Record<string, Edge>>;
type StretchMeta = { main?: { edge?: EdgeMap } | null; tails?: Array<{ edge?: EdgeMap }> };
type Stretches = WithStretches<{ edge?: EdgeMap }>;
const clock = (m: number) => { const t = Math.round(m) % MINUTES_PER_DAY; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
/** The card's period edge as words ("every 4 from 7:28"), so a change in its time or spacing is one line. */
export const edgeText = (e: Edge) => `every ${e.every} ${e.from != null ? `from ${clock(e.from)}` : `until ${clock(e.until ?? 0)}`}${e.then != null ? `, then every ${e.then}` : ''}${e.thenGap != null ? `, with one ${e.thenGap} gap` : ''}${e.stretch != null ? ` (${e.stretch === 'main' ? 'main' : `branch ${e.stretch}`})` : ''}`;
function edgeTexts(edges: EdgeMap | undefined): Texts {
  return Object.fromEntries(Object.entries(edges ?? {}).filter(([, e]) => e).map(([k, e]) => [k, edgeText(e!)]));
}
/** Each stretch's own edge (CIV-1251), the branch rows' words, joined per period. */
function stretchEdgeTexts(meta: StretchMeta | undefined): Texts {
  const out: Record<string, string[]> = {};
  const add = (label: string, edges: EdgeMap | undefined) => {
    for (const [k, e] of Object.entries(edges ?? {})) if (e) (out[k] ??= []).push(`${label}: ${edgeText(e)}`);
  };
  add('main', meta?.main?.edge);
  (meta?.tails ?? []).forEach((t, i) => add(`branch ${i}`, t.edge));
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('; ')]));
}

/** CIV-3921: the row's part-period words per period its headline numbers (rowTrips' own reading, the card's words), so the dump prints "45 (every 45 min until 8:41 PM)", not bare "45". */
function rowWords(p: Record<string, unknown>): Texts {
  const figures = (p.headwayByPeriod ?? {}) as Figures;
  const out: Texts = {};
  for (const period of PERIOD_KEYS) {
    if (figures[period] == null) continue;
    const words = rowTrips(p as unknown as ShapeProperties, period).partPeriod;
    if (words) out[period] = words;
  }
  return out;
}

function summarize(dir: string): Summary {
  const out: Summary = {};
  for (const slug of readdirSync(dir).sort()) {
    const path = resolve(dir, slug, `${slug}.json`);
    if (!existsSync(path)) continue;
    out[slug] = summarizeFeatures((JSON.parse(readFileSync(path, 'utf8')) as { features?: Array<{ properties?: Record<string, unknown> }> }).features ?? []);
  }
  return out;
}

// CIV-4265: the one public tier lookup (shared/publicTierIndex.ts), not a copy of it.
const tierOf = publicTierIndex;

type What = 'route figure' | 'direction figure' | 'steady' | 'longest gap' | 'card edge' | 'stretch edges' | 'headline';
export type Change = { slug: string; route: string; day: string; direction: string; period: string; what: What; before: number | boolean | string | null; after: number | boolean | string | null; /** CIV-3921: a headline change's part-period words on each side, printed beside its number. */ beforeWords?: string; afterWords?: string };

/** Largest first: a figure gained or lost, then by minutes changed; a flag change last. */
const size = (c: Change) => (typeof c.before !== 'number' && c.before != null) || (typeof c.after !== 'number' && c.after != null) ? 0
  : (c.before == null || c.after == null ? Infinity : Math.abs((c.after as number) - (c.before as number)));

const directionKey = (r: Row) => JSON.stringify([r.route, r.day, r.direction.split(' to ')[0]]);

/**
 * CIV-6782: a direction's figure is one value stamped on every row of the direction. A row with no figure of its own in the
 * period (Kingston 2's few trips to Bus Terminal) only repeats it, so the line names the row whose own headline is nearest to
 * it (Train Station, every 30): the row it was read from. No such row: the line keeps the row's own name.
 */
function figureDirection(row: Row, siblings: readonly Row[], period: string, value: number): string {
  if (!row.headline || row.headline[period] != null) return row.direction;
  let named: Row | undefined;
  const off = (r: Row) => Math.abs(r.headline![period]! - value);
  for (const s of siblings) if (s.headline?.[period] != null && (!named || off(s) < off(named))) named = s;
  return named?.direction ?? row.direction;
}

export function diffSummaries(before: Summary, after: Summary): { report: string; changes: Change[] } {
  const slugs = Object.keys(after).filter(slug => before[slug]).sort();
  const oneSide = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(slug => !before[slug] || !after[slug]).sort();
  const changes: Change[] = [];
  let unmatchedRows = 0;
  let figuresOnly = false;
  for (const slug of slugs) {
    const seenRoute = new Set<string>();
    const seenDirection = new Set<string>();
    const [beforeRows, afterRows] = [before[slug], after[slug]].map(rows => Map.groupBy(Object.values(rows), directionKey));
    for (const [key, a] of Object.entries(after[slug])) {
      const b = before[slug][key];
      if (!b) { unmatchedRows++; continue; }
      const sides: Array<[What, Figures | Flags | Texts | undefined, Figures | Flags | Texts | undefined]> = [
        ['route figure', b.routeFigure, a.routeFigure], ['direction figure', b.directionFigure, a.directionFigure],
        ['steady', b.steady, a.steady], ['longest gap', b.longestGap, a.longestGap],
        ['card edge', b.edge, a.edge], ['stretch edges', b.stretchEdges, a.stretchEdges], ['headline', b.headline, a.headline],
      ];
      for (const [what, bv, av] of sides) {
        if (bv === undefined || av === undefined) { figuresOnly = true; continue; }
        for (const period of new Set([...PERIOD_KEYS, ...Object.keys(bv), ...Object.keys(av)])) {
          const from = bv[period] ?? null;
          const to = av[period] ?? null;
          if (from === to) continue;
          // The route figure is the same on every row of the route that day: one line for it.
          if (what === 'route figure') {
            const once = JSON.stringify([a.route, a.day, period]);
            if (seenRoute.has(once)) continue;
            seenRoute.add(once);
          }
          let direction = what === 'route figure' ? 'route' : a.direction;
          if (what === 'direction figure') {
            // The side that has the figure says which row it was read from; both, the change's.
            const [own, rows, value] = to != null ? [a, afterRows, to] : [b, beforeRows, from];
            direction = figureDirection(own, rows.get(directionKey(own)) ?? [], period, value as number);
            // Two rows that repeat one figure are one line, once both name the row it came from.
            const once = JSON.stringify([a.route, a.day, direction, period, from, to]);
            if (direction !== a.direction && seenDirection.has(once)) continue;
            seenDirection.add(once);
          }
          const bw = b.words?.[period], aw = a.words?.[period];
          const words = what === 'headline' ? { ...(bw ? { beforeWords: bw } : {}), ...(aw ? { afterWords: aw } : {}) } : {};
          changes.push({ slug, route: a.route, day: a.day, direction, period, what, before: from, after: to, ...words });
        }
      }
    }
    unmatchedRows += Object.keys(before[slug]).filter(key => !after[slug][key]).length;
  }
  changes.sort((x, y) => x.slug.localeCompare(y.slug) || size(y) - size(x)
    || x.route.localeCompare(y.route, undefined, { numeric: true }) || x.day.localeCompare(y.day) || x.period.localeCompare(y.period) || x.what.localeCompare(y.what) || x.direction.localeCompare(y.direction));

  // Routes are counted by agency and route name held together as one key, so a name with spaces is one route.
  const routeKey = (c: Change) => JSON.stringify([c.slug, c.route]);
  const routesOf = (list: Change[]) => new Set(list.map(routeKey)).size;
  const routeFigures = changes.filter(c => c.what === 'route figure');
  const both = routeFigures.filter((c): c is Change & { before: number; after: number } => typeof c.before === 'number' && typeof c.after === 'number');
  const crossed = (limit: number) => both.filter(c => (c.before <= limit) !== (c.after <= limit));
  const perAgency = new Map<string, Set<string>>();
  for (const c of changes) perAgency.set(c.slug, (perAgency.get(c.slug) ?? new Set()).add(c.route));
  const show = (v: Change['before']) => (v == null || v === '' ? 'none' : typeof v === 'boolean' ? (v ? 'steady' : 'not steady') : String(v));
  const report = [
    `Compared ${slugs.length} agencies: ${routesOf(changes)} routes with a change, ${changes.length} changed cells (${routeFigures.length} route figures, ${changes.filter(c => c.what === 'direction figure').length} direction figures, ${changes.filter(c => c.what === 'steady').length} steady flags, ${changes.filter(c => c.what === 'longest gap').length} longest gaps, ${changes.filter(c => c.what === 'card edge').length} card edges, ${changes.filter(c => c.what === 'stretch edges').length} stretch edges, ${changes.filter(c => c.what === 'headline').length} headlines).`,
    ...(figuresOnly ? ['One side has no steady flags or longest gaps (an older summary): only the figures are compared.'] : []),
    ...(unmatchedRows > 0 ? [`${unmatchedRows} rows are on one side only (not compared).`] : []),
    ...(oneSide.length > 0 ? [`Agencies on one side only (not compared): ${oneSide.join(', ')}.`] : []),
    '',
    'Route figures (the map and its filter):',
    `- Shorter: ${routesOf(both.filter(c => c.after < c.before))} routes (${both.filter(c => c.after < c.before).length} cells). Longer: ${routesOf(both.filter(c => c.after > c.before))} routes (${both.filter(c => c.after > c.before).length} cells).`,
    `- From none to a value: ${routesOf(routeFigures.filter(c => c.before == null))} routes. From a value to none: ${routesOf(routeFigures.filter(c => c.after == null))} routes.`,
    `- Crossed 15 minutes: ${routesOf(crossed(15))} routes (${crossed(15).filter(c => c.after <= 15).length} cells to 15 or under, ${crossed(15).filter(c => c.after > 15).length} cells to over 15).`,
    `- Crossed any tier boundary (${PUBLIC_TIER_MAXES.join(', ')}): ${routesOf(both.filter(c => tierOf(c.before) !== tierOf(c.after)))} routes (${both.filter(c => tierOf(c.before) !== tierOf(c.after)).length} cells).`,
    '',
    'Headlines (the route card\'s "every N min", all day and per period):',
    ...(() => {
      const h = changes.filter((c): c is Change & { before: number; after: number } => c.what === 'headline' && typeof c.before === 'number' && typeof c.after === 'number');
      const gone = changes.filter(c => c.what === 'headline' && (c.before == null) !== (c.after == null));
      return [
        `- More frequent: ${routesOf(h.filter(c => c.after < c.before))} routes (${h.filter(c => c.after < c.before).length} cells). Less frequent: ${routesOf(h.filter(c => c.after > c.before))} routes (${h.filter(c => c.after > c.before).length} cells).`,
        `- Gained or lost a headline: ${routesOf(gone)} routes (${gone.length} cells). Crossed a tier boundary: ${routesOf(h.filter(c => tierOf(c.before) !== tierOf(c.after)))} routes (${h.filter(c => tierOf(c.before) !== tierOf(c.after)).length} cells).`,
      ];
    })(),
    '',
    `Routes changed per agency (${perAgency.size} agencies):`,
    ...[...perAgency].sort((x, y) => y[1].size - x[1].size || x[0].localeCompare(y[0])).map(([slug, routes]) => `- ${slug}: ${routes.size}`),
    '',
    '| Agency | Route | Day | Direction | Period | What | Before | After |',
    '|---|---|---|---|---|---|---|---|',
    ...changes.map(c => `| ${c.slug} | ${c.route} | ${c.day} | ${c.direction} | ${c.period} | ${c.what} | ${show(c.before)}${c.beforeWords ? ` (${c.beforeWords})` : ''} | ${show(c.after)}${c.afterWords ? ` (${c.afterWords})` : ''} |`),
  ].join('\n');
  return { report, changes };
}

/**
 * #1523: the run date a side was processed at, from the build-settings.json the dry run writes
 * beside its figures (in the side's folder, or beside the summary file), as YYYYMMDD in the
 * pipeline's zone; null when the side records none (a run from before #1523, or a local folder).
 */
export function sideRunDate(path: string): string | null {
  const dir = existsSync(path) && statSync(path).isDirectory() ? path : dirname(path);
  const settings = join(dir, 'build-settings.json');
  if (!existsSync(settings)) return null;
  const runAt = (JSON.parse(readFileSync(settings, 'utf8')) as { runAt?: string }).runAt;
  if (!runAt) return null;
  const at = new Date(runAt);
  return Number.isNaN(at.getTime()) ? null : pipelineRunDateYmd(at);
}

/** CIV-7280: the run's report.json beside those figures, which names the timetables it read. */
export function sideReport(path: string): TimetableReport | null {
  const report = join(existsSync(path) && statSync(path).isDirectory() ? path : dirname(path), 'report.json');
  return existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) as TimetableReport : null;
}

/**
 * #1523: two runs read at different dates do not compare (the pipeline reads "today" for the service
 * week and feed selection): an error message when both record a run date and they differ, a warning
 * when either records none, else null.
 */
export function runDateCheck(before: string | null, after: string | null): { error?: string; warning?: string } {
  if (before && after) return before === after ? {} : { error: `The two runs read different dates (before ${before}, after ${after}), so their figures do not compare. Rerun with the same run_at (rebuild-release.yml) or ATLAS_RUN_AT (local).` };
  return { warning: 'Run dates not recorded on both sides: if the runs straddle midnight (Toronto), their differences may be the date, not the code (#1523).' };
}

function main(): void {
  const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const load = (path: string): Summary => (statSync(path).isDirectory() ? summarize(path) : JSON.parse(readFileSync(path, 'utf8')) as Summary);
  const summaryDir = arg('summary');
  const outPath = arg('out');
  if (summaryDir) {
    if (!outPath) throw new Error('--summary needs --out=<file.json>');
    const summary = summarize(resolve(summaryDir));
    writeFileSync(resolve(outPath), JSON.stringify(summary));
    console.log(`Wrote the period figures of ${Object.keys(summary).length} agencies to ${outPath}`);
    return;
  }
  const beforeArg = arg('before');
  const afterArg = arg('after');
  if (!beforeArg || !afterArg) throw new Error('Usage: npx tsx scripts/audit/diff-period-figures.ts --before=<dir or file.json> --after=<dir or file.json> [--out=<file.md>] [--feed-change=<feed>,<feed>]');
  const check = runDateCheck(sideRunDate(resolve(beforeArg)), sideRunDate(resolve(afterArg)));
  if (check.error && !process.argv.includes('--allow-run-date-mismatch')) throw new Error(check.error);
  const timetables = timetableCheck(sideReport(resolve(beforeArg)), sideReport(resolve(afterArg)), undefined, intendedFeeds(process.argv));
  if (timetables.error && !process.argv.includes(ALLOW_TIMETABLE_MISMATCH)) throw new Error(timetables.error);
  const { report: body } = diffSummaries(load(resolve(beforeArg)), load(resolve(afterArg)));
  const note = check.error ? `**Warning (#1523):** ${check.error}` : check.warning ? `Note (#1523): ${check.warning}` : '';
  const timetableNote = timetables.error ?? timetables.warning;
  const report = [note, timetableNote && `Note: ${timetableNote}`, intendedNote(timetables.intended), body].filter(Boolean).join('\n\n');
  if (outPath) writeFileSync(resolve(outPath), `${report}\n`);
  console.log(report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

/**
 * History v2 reader (pure: no DOM, no network). Contract: docs/data/DATA_HISTORY.md, "History v2 reader contract".
 *
 * What it does
 *  - parseHistoryV2Sidecar: validates one sidecar history-v2/{slug}/{periodKey}.json (all routes of one agency period).
 *  - parseHistoryAgencyV2: validates the agency-level file (the build output: { slug, routes: [{ snapshots }] }),
 *    which is also the shape of one entry of history-config.json.
 *  - parseHistoryShapes: validates the agency shapes file (per-year route lines, stored once, referenced by index).
 *  - selectors the UI uses: routesForYear, yearsAvailable, snapshotValue, snapshotFlag, shapeForYear.
 *
 * Rules the UI must keep
 *  - Blank is blank: a missing weekend value means "unknown". Never show it as 0 and never fill it in.
 *  - {none:true} means the feed positively has no service that day. It is not blank and not 0.
 *  - Flags (fast / slow / limited) are stored, never hidden. The UI decides how to word them.
 *  - Old v1 snapshots (no `v2`) are fine: weekday is weekdayHeadwayMin, weekend is blank.
 *  - A route's line for a year comes from shapeForYear. {kind:'none'} means no shape stored for that year; the reader
 *    never substitutes anything. The UI chooses the fallback: today's line for that route, and the latest year always
 *    uses today's map.
 *
 * Forward compatible: unknown extra fields are ignored and kept as they are. Validation never throws;
 * it returns a typed error. A newer sidecar `version` is reported as 'unsupported-version', not guessed at.
 */
import type { HistoryDayValue, HistoryFlag, HistoryShapeLine, HistoryShapesFile, HistorySnapshotV2, HistoryV2Sidecar } from './historyV2.js';
import { yearOfRefDate } from './historyV2.js';
import { PERIOD_KEYS } from './config.js';

export type { HistoryFlag, HistoryShapeLine, HistoryShapesFile, HistorySnapshotV2, HistoryV2Sidecar };

export type HistoryV2ErrorCode =
  | 'not-object'
  | 'unsupported-version'
  | 'missing-field'
  | 'bad-field';

export interface HistoryV2Error {
  code: HistoryV2ErrorCode;
  /** Where it went wrong, e.g. `routes.12.sat`. */
  path: string;
  message: string;
}

export type HistoryV2Result<T> = { ok: true; value: T } | { ok: false; error: HistoryV2Error };

export type HistoryDay = 'weekday' | 'sat' | 'sun';

/** What a snapshot says about one day. `blank` = unknown (never 0); `none` = the feed has no service. */
export type SnapshotValue =
  | { kind: 'value'; min: number }
  | { kind: 'limited' }
  | { kind: 'none' }
  | { kind: 'blank' };

/** The least a snapshot needs (the UI's RouteSnapshot satisfies this). */
export interface HistorySnapshotLike {
  label: string;
  year: number;
  /** null (blank) only on a weekend-only v2 snapshot; the v2 `rep` is authoritative there. */
  weekdayHeadwayMin: number | null;
  periodKey?: string;
  v2?: HistorySnapshotV2;
  /** CIV-4851: build-history marks a snapshot read the older way (a pre-v2 file, or a sidecar without `reading`). */
  olderReading?: true;
  /** The build-appended "today" endpoint (no `v2` body): its figures are the current grade, read the current way. */
  currentReading?: true;
}

/** CIV-4851: true when the snapshot's figure was read the older way: it has no v2 body (unless the build marked it the current reading), or the build marked it. */
export function snapshotReadOlderWay(s: { v2?: unknown; olderReading?: unknown; currentReading?: unknown }): boolean {
  return s.olderReading === true || (!s.v2 && s.currentReading !== true);
}

/**
 * CIV-6036: how a snapshot's figure was read. 'current' is today's way; 'older' is a v2 body read by the slowest branch;
 * 'single' is a pre-v2 save (one direction's own wait), and 'reread' a pre-v2 save re-read to the map's grade (CIV-5068).
 * The build-appended "today" endpoint carries no `v2` body but is today's grade read the current way, so it is marked
 * `currentReading` at build and reads 'current', never 'reread' (which would hide a real change to today).
 */
export type HistoryReadingWay = 'current' | 'older' | 'single' | 'reread';
export function snapshotReadingWay(s: { v2?: unknown; olderReading?: unknown; currentReading?: unknown }): HistoryReadingWay {
  if (s.currentReading === true) return 'current';
  const marked = s.olderReading === true;
  return s.v2 ? (marked ? 'older' : 'current') : marked ? 'single' : 'reread';
}

/**
 * CIV-6036: whether two snapshots can be compared: only when both were read the same way. A difference between two ways of
 * reading can be the reading alone (STM 64's AM peak, 30 in 2015 and 8 in 2026: the 8 is one direction's wait). Two pre-v2
 * saves never compare, since nothing says they hold the same direction (STM 64 again: 33 in 2025, then 8).
 */
export function readSameWay(a: { v2?: unknown; olderReading?: unknown; currentReading?: unknown }, b: { v2?: unknown; olderReading?: unknown; currentReading?: unknown }): boolean {
  return waysCompare(snapshotReadingWay(a), snapshotReadingWay(b));
}

/** readSameWay's rule for two ways of reading already worked out: History and the MCP's route_history both ask this one (CIV-6126). */
export function waysCompare(a: HistoryReadingWay, b: HistoryReadingWay): boolean {
  return a !== 'single' && a === b;
}

/**
 * CIV-4921: whether an agency's year was read the older way (CIV-4851): any snapshot in that year was. History Compare
 * labels a pick across that line, since a compare across it can show changes that are only the reading.
 */
export function yearReadOlderWay(agency: { routes: Array<{ snapshots: Array<{ year: number; v2?: unknown; olderReading?: unknown }> }> }, year: number): boolean {
  return agency.routes.some(r => r.snapshots.some(s => s.year === year && snapshotReadOlderWay(s)));
}

export interface HistoryRouteLike<S extends HistorySnapshotLike = HistorySnapshotLike> {
  routeShortName: string;
  routeName?: string;
  snapshots: S[];
}

export interface HistoryAgencyLike<S extends HistorySnapshotLike = HistorySnapshotLike> {
  slug: string;
  routes: Array<HistoryRouteLike<S>>;
}

const fail = (code: HistoryV2ErrorCode, path: string, message: string): { ok: false; error: HistoryV2Error } =>
  ({ ok: false, error: { code, path, message } });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isMinutes = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isRefDate = (v: unknown): v is string => typeof v === 'string' && yearOfRefDate(v) != null;
const FLAGS: readonly string[] = ['fast', 'slow', 'limited'];

function checkRep(v: unknown, path: string): HistoryV2Error | null {
  if (!isObj(v)) return { code: 'missing-field', path, message: 'rep must be an object' };
  if (v.h !== undefined && !isMinutes(v.h)) return { code: 'bad-field', path: `${path}.h`, message: 'h must be a positive number of minutes' };
  if (v.lim !== undefined && v.lim !== true) return { code: 'bad-field', path: `${path}.lim`, message: 'lim must be true when present' };
  if (v.h !== undefined && v.lim !== undefined) return { code: 'bad-field', path, message: 'rep cannot have both h and lim' };
  if (v.p !== undefined && !isObj(v.p)) return { code: 'bad-field', path: `${path}.p`, message: 'p must be an object' };
  if (v.t !== undefined && (!isMinutes(v.t) || v.h === undefined)) return { code: 'bad-field', path: `${path}.t`, message: 't must be a positive number of minutes beside h' };
  if (v.tp !== undefined && !isObj(v.tp)) return { code: 'bad-field', path: `${path}.tp`, message: 'tp must be an object' };
  return null;
}

function checkDay(v: unknown, path: string): HistoryV2Error | null {
  if (v === undefined) return null; // absent = blank
  if (!isObj(v)) return { code: 'bad-field', path, message: 'day value must be an object' };
  if (v.none !== undefined) {
    return v.none === true && v.h === undefined && v.lim === undefined && v.p === undefined && v.t === undefined && v.tp === undefined ? null
      : { code: 'bad-field', path, message: 'none must be exactly {none:true}' };
  }
  if (v.p !== undefined && !isObj(v.p)) return { code: 'bad-field', path: `${path}.p`, message: 'p must be an object' };
  if (v.lim !== undefined) {
    return v.lim === true && v.h === undefined && v.t === undefined && v.tp === undefined ? null
      : { code: 'bad-field', path, message: 'lim must be exactly {lim:true} (with optional p)' };
  }
  if (!isMinutes(v.h)) return { code: 'bad-field', path, message: 'day value needs h > 0, lim:true or none:true' };
  // CIV-1431: the day's shared-stretch values, as on rep: t beside h, tp an object.
  if (v.t !== undefined && !isMinutes(v.t)) return { code: 'bad-field', path: `${path}.t`, message: 't must be a positive number of minutes beside h' };
  if (v.tp !== undefined && !isObj(v.tp)) return { code: 'bad-field', path: `${path}.tp`, message: 'tp must be an object' };
  return null;
}

/** CIV-1850: absent, or a non-empty list of known periods with no repeats. */
function checkNoTripPeriods(v: unknown, path: string): HistoryV2Error | null {
  if (v === undefined) return null;
  return Array.isArray(v) && v.length > 0 && v.every(p => (PERIOD_KEYS as readonly unknown[]).includes(p)) && new Set(v).size === v.length ? null
    : { code: 'bad-field', path, message: 'noTripPeriods must be a non-empty list of known periods' };
}

function checkFlag(v: unknown, path: string): HistoryV2Error | null {
  return v === undefined || (typeof v === 'string' && FLAGS.includes(v)) ? null
    : { code: 'bad-field', path, message: 'flag must be fast, slow or limited' };
}

/** Validate one sidecar object (history-v2/{slug}/{periodKey}.json). Never throws. */
export function parseHistoryV2Sidecar(input: unknown): HistoryV2Result<HistoryV2Sidecar> {
  if (!isObj(input)) return fail('not-object', '', 'sidecar must be a JSON object');
  if (input.version === undefined) return fail('missing-field', 'version', 'version is required');
  if (input.version !== 2) return fail('unsupported-version', 'version', `unsupported sidecar version ${String(input.version)}`);
  if (typeof input.slug !== 'string' || !input.slug) return fail('missing-field', 'slug', 'slug is required');
  if (typeof input.periodKey !== 'string' || !input.periodKey) return fail('missing-field', 'periodKey', 'periodKey is required');
  if (!isRefDate(input.refDate)) return fail('bad-field', 'refDate', 'refDate must be a real YYYYMMDD date string');
  if (!isObj(input.routes)) return fail('missing-field', 'routes', 'routes must be an object');
  for (const [key, route] of Object.entries(input.routes)) {
    const base = `routes.${key}`;
    if (!isObj(route)) return fail('bad-field', base, 'route must be an object');
    const err = checkRep(route.rep, `${base}.rep`) ?? checkDay(route.sat, `${base}.sat`) ?? checkDay(route.sun, `${base}.sun`) ?? checkFlag(route.flag, `${base}.flag`)
      ?? checkNoTripPeriods(route.noTripPeriods, `${base}.noTripPeriods`);
    if (err) return { ok: false, error: err };
  }
  return { ok: true, value: input as unknown as HistoryV2Sidecar };
}

function checkSnapshotV2(v: unknown, path: string): HistoryV2Error | null {
  if (!isObj(v)) return { code: 'bad-field', path, message: 'v2 must be an object' };
  if (!isRefDate(v.refDate)) return { code: 'bad-field', path: `${path}.refDate`, message: 'refDate must be a real YYYYMMDD date string' };
  if (typeof v.key !== 'string') return { code: 'missing-field', path: `${path}.key`, message: 'key is required' };
  return checkRep(v.rep, `${path}.rep`) ?? checkDay(v.sat, `${path}.sat`) ?? checkDay(v.sun, `${path}.sun`) ?? checkFlag(v.flag, `${path}.flag`);
}

/**
 * Validate an agency-level history object: `{ slug, routes: [{ routeShortName, snapshots: [...] }] }`.
 * Snapshots may be v1 (no `v2`) or v2. Extra fields (geometry, headwayByPeriod, name, ...) are kept untouched.
 */
export function parseHistoryAgencyV2<S extends HistorySnapshotLike = HistorySnapshotLike>(input: unknown): HistoryV2Result<HistoryAgencyLike<S>> {
  if (!isObj(input)) return fail('not-object', '', 'agency history must be a JSON object');
  if (typeof input.slug !== 'string' || !input.slug) return fail('missing-field', 'slug', 'slug is required');
  if (!Array.isArray(input.routes)) return fail('missing-field', 'routes', 'routes must be an array');
  for (let i = 0; i < input.routes.length; i++) {
    const route: unknown = input.routes[i];
    const rp = `routes.${i}`;
    if (!isObj(route)) return fail('bad-field', rp, 'route must be an object');
    if (typeof route.routeShortName !== 'string') return fail('missing-field', `${rp}.routeShortName`, 'routeShortName is required');
    if (!Array.isArray(route.snapshots)) return fail('missing-field', `${rp}.snapshots`, 'snapshots must be an array');
    for (let j = 0; j < route.snapshots.length; j++) {
      const snap: unknown = route.snapshots[j];
      const sp = `${rp}.snapshots.${j}`;
      if (!isObj(snap)) return fail('bad-field', sp, 'snapshot must be an object');
      if (typeof snap.label !== 'string') return fail('missing-field', `${sp}.label`, 'label is required');
      if (typeof snap.year !== 'number' || !Number.isInteger(snap.year)) return fail('bad-field', `${sp}.year`, 'year must be an integer');
      // Old v1 weekday value; a v2 snapshot's own rep is authoritative, so this may be anything numeric there.
      if (snap.v2 === undefined && !isMinutes(snap.weekdayHeadwayMin)) return fail('bad-field', `${sp}.weekdayHeadwayMin`, 'weekdayHeadwayMin must be a positive number');
      if (snap.v2 !== undefined) {
        const err = checkSnapshotV2(snap.v2, `${sp}.v2`);
        if (err) return { ok: false, error: err };
      }
    }
  }
  return { ok: true, value: input as unknown as HistoryAgencyLike<S> };
}

function dayValue(d: HistoryDayValue | undefined): SnapshotValue {
  if (!d) return { kind: 'blank' };
  if ('none' in d && d.none) return { kind: 'none' };
  if ('lim' in d && d.lim) return { kind: 'limited' };
  if ('h' in d && isMinutes(d.h)) return { kind: 'value', min: d.h };
  return { kind: 'blank' };
}

/**
 * One day's value for a snapshot. Blank (unknown) is never turned into 0.
 * v2 weekday = rep.h (min) or rep.lim (limited); no number and no lim = blank.
 * v1 snapshot: weekday = weekdayHeadwayMin, weekend = blank.
 */
export function snapshotValue(snapshot: HistorySnapshotLike, day: HistoryDay): SnapshotValue {
  const v2 = snapshot.v2;
  if (!v2) {
    if (day !== 'weekday') return { kind: 'blank' };
    return isMinutes(snapshot.weekdayHeadwayMin) ? { kind: 'value', min: snapshot.weekdayHeadwayMin } : { kind: 'blank' };
  }
  if (day === 'weekday') {
    if (v2.rep?.lim) return { kind: 'limited' };
    return isMinutes(v2.rep?.h) ? { kind: 'value', min: v2.rep.h } : { kind: 'blank' };
  }
  return dayValue(day === 'sat' ? v2.sat : v2.sun);
}

/** The stored flag (fast / slow / limited), or undefined. v1 snapshots have none. */
export function snapshotFlag(snapshot: HistorySnapshotLike): HistoryFlag | undefined {
  return snapshot.v2?.flag;
}

export interface YearRoute<S extends HistorySnapshotLike, R extends HistoryRouteLike<S>> {
  route: R;
  snapshot: S;
  /** Period the kept snapshot came from (undefined for old data without one). */
  periodKey?: string;
  /** Real service day, YYYYMMDD (v2 only). */
  refDate?: string;
  /**
   * #1591: the year this route's number is carried from, when the route has no snapshot of its own in the year. Older
   * History data (snapshots with no `v2`) saved a snapshot only when a route's frequency changed, so an unchanged year
   * has none; the route ran with its last number. Absent for a snapshot of the year itself.
   */
  carriedFrom?: number;
}

/** Sort key: real date when known, else the period key, so a stray duplicate resolves to the latest. */
const rank = (s: HistorySnapshotLike): string => s.v2?.refDate ?? s.periodKey ?? '';

/**
 * The routes in `year`, each with its one snapshot. The build keeps one snapshot per route per year; if data ever carries
 * two, the one with the latest refDate (then period key) wins. Route order is the agency's order.
 *
 * A route with no snapshot in the year is carried forward (#1591) from its last snapshot before the year, only when all
 * of these hold, and is otherwise left out (absent, not zero):
 *  - that snapshot and the route's next one after the year are both older History data (no `v2`), which saved a snapshot
 *    only when the frequency changed, and both were read the same way (CIV-6036: across a single-to-re-read boundary
 *    the carried figure would be coloured as the grade in the gap years though the two saves are never compared).
 *    Year-by-year (v2) data lists every year a route ran, so a gap there means it didn't;
 *  - the route has a snapshot after the year, so it still ran then (nothing is carried past a route's last snapshot);
 *  - Atlas has a schedule for the agency that year: the agency's `coverageYears` when published, else a year in which
 *    some route has a snapshot (yearsAvailable). Nothing is invented for a year outside that.
 */
export function routesForYear<S extends HistorySnapshotLike, R extends HistoryRouteLike<S>>(
  agency: { routes: R[]; coverageYears?: readonly number[] },
  year: number,
): Array<YearRoute<S, R>> {
  const out: Array<YearRoute<S, R>> = [];
  let covered: boolean | undefined;
  const isCovered = () => (covered ??= (agency.coverageYears?.length ? agency.coverageYears : yearsAvailable(agency)).includes(year));
  for (const route of agency.routes) {
    let best: S | undefined, before: S | undefined, after: S | undefined;
    for (const s of route.snapshots) {
      if (s.year === year) { if (!best || rank(s) >= rank(best)) best = s; }
      else if (s.year < year) { if (!before || s.year > before.year || (s.year === before.year && rank(s) >= rank(before))) before = s; }
      else if (!after || s.year < after.year) after = s;
    }
    if (best) out.push({ route, snapshot: best, periodKey: best.periodKey, refDate: best.v2?.refDate });
    else if (before && after && !before.v2 && !after.v2 && snapshotReadingWay(before) === snapshotReadingWay(after) && isCovered()) out.push({ route, snapshot: before, periodKey: before.periodKey, carriedFrom: before.year });
  }
  return out;
}

/** Years with at least one kept snapshot, ascending. */
export function yearsAvailable(agency: { routes: Array<{ snapshots: Array<{ year: number }> }> }): number[] {
  const years = new Set<number>();
  for (const r of agency.routes) for (const s of r.snapshots) years.add(s.year);
  return [...years].sort((a, b) => a - b);
}

const isCoord = (v: unknown): v is number[] => Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number'
  && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Math.abs(v[0]) <= 180 && Math.abs(v[1]) <= 90;

/**
 * Validate an agency shapes file (`{version:1, slug, decimals, toleranceM, shapes, approx?, years}`). Never throws.
 * Checks every line (>= 2 [lon, lat] pairs) and every reference (an integer inside `shapes`), so shapeForYear can
 * trust a parsed file. A newer `version` is 'unsupported-version', not guessed at.
 */
export function parseHistoryShapes(input: unknown): HistoryV2Result<HistoryShapesFile> {
  if (!isObj(input)) return fail('not-object', '', 'shapes file must be a JSON object');
  if (input.version === undefined) return fail('missing-field', 'version', 'version is required');
  if (input.version !== 1) return fail('unsupported-version', 'version', `unsupported shapes version ${String(input.version)}`);
  if (typeof input.slug !== 'string' || !input.slug) return fail('missing-field', 'slug', 'slug is required');
  if (!Array.isArray(input.shapes)) return fail('missing-field', 'shapes', 'shapes must be an array');
  if (!isObj(input.years)) return fail('missing-field', 'years', 'years must be an object');
  const n = input.shapes.length;
  for (let i = 0; i < n; i++) {
    const line: unknown = input.shapes[i];
    if (!Array.isArray(line) || line.length < 2 || !line.every(isCoord)) return fail('bad-field', `shapes.${i}`, 'a shape must be a list of at least 2 [lon, lat] pairs');
  }
  if (input.approx !== undefined) {
    if (!Array.isArray(input.approx) || !input.approx.every(v => Number.isInteger(v) && v >= 0 && v < n)) return fail('bad-field', 'approx', 'approx must list valid shape indexes');
  }
  for (const [year, routes] of Object.entries(input.years)) {
    if (!/^\d{4}$/.test(year)) return fail('bad-field', `years.${year}`, 'year must be a 4-digit key');
    if (!isObj(routes)) return fail('bad-field', `years.${year}`, 'year entry must be an object');
    for (const [key, idx] of Object.entries(routes)) {
      if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= n) return fail('bad-field', `years.${year}.${key}`, 'shape reference must be an index into shapes');
    }
  }
  return { ok: true, value: input as unknown as HistoryShapesFile };
}

/** What the shapes file says about one route in one year. `none` = no shape stored for that year (the reader never falls back; the UI chooses the fallback). */
export type ShapeForYear =
  | { kind: 'shape'; coordinates: HistoryShapeLine; /** Drawn from the stop order, not a published shape. */ approximate: boolean }
  | { kind: 'none' };

/**
 * The line to draw for `routeKey` in `year`. Only that year's entry is read: a missing file, year or route is
 * `{kind:'none'}`, and the reader itself falls back to nothing (the UI draws today's line for that route instead).
 * `routeKey` is the route's key (`routeShortName` in the agency file, i.e. historyRouteKey). Never throws.
 */
export function shapeForYear(shapes: HistoryShapesFile | null | undefined, routeKey: string, year: number): ShapeForYear {
  const idx = shapes?.years?.[String(year)]?.[routeKey];
  if (typeof idx !== 'number') return { kind: 'none' };
  const line = shapes?.shapes?.[idx];
  if (!Array.isArray(line) || line.length < 2) return { kind: 'none' };
  return { kind: 'shape', coordinates: line, approximate: shapes?.approx?.includes(idx) === true };
}

/** Dev-only base-URL override for local fixtures (see the contract). Ignored in every built site. */
const devBase: unknown =
  typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, unknown> })?.env?.DEV
    ? (import.meta as { env?: Record<string, unknown> }).env?.VITE_HISTORY_V2_BASE
    : undefined;
export const HISTORY_V2_BASE_OVERRIDE: string | undefined =
  typeof devBase === 'string' && devBase ? devBase.replace(/\/$/, '') : undefined;

/** URLs under a base (fixtures: tmp/dev-history-v2 served at /dev-history-v2). */
export const historyV2AgencyUrl = (base: string, slug: string): string => `${base}/${slug}-v2-agency.json`;

/** Agency shapes file under a base (fixtures: tmp/dev-history-v2). In production it is atlas/history-v2-shapes/{slug}.json. */
export const historyV2ShapesUrl = (base: string, slug: string): string => `${base}/${slug}-v2-shapes.json`;

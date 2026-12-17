/**
 * CIV-4851 (GitHub #1515): re-read History's OLDER v1 route saves by the map's own reader.
 *
 * The current-schedule builders now store each route's Weekday headwayByPeriod as routeGradeByPeriod(all the route's
 * Weekday features), with trunkHeadwayByPeriod from historyListLowEndByPeriod over it. This module plans the same
 * re-read for a v1 file written earlier (history/{slug}/{route}/{periodKey}.json): it rebuilds the period's features
 * from the archived zip (or, for the current feed period, the live release's agency GeoJSON), applies the builders'
 * own calls, and keeps every other field of the saved body as it was. Pure and injectable; the CLI is
 * history-v1-grade-reread.ts. Planning never writes; applyReread is the only writer and takes an injected store.
 */
import type { HeadwayByPeriod } from '../shared/config.js';
import { routeGradeByPeriod } from '../shared/routeGradeByPeriod.js';
import { historyRouteKey } from './historyRouteKey.js';
import { historyListLowEndByPeriod } from './historyV2.js';
import { routeKeyMismatch } from './historyV2NoTrip.js';
import { pinnedReadFor, type PinnedRead } from './historyV2Pin.js';
import type { HistoryV2Sidecar } from '../shared/historyV2.js';
import { pipelineRunDateYmd } from './pipelineTimeZone.js';
import { serviceAnchor } from './service-days/days.js';

/**
 * CIV-5060 (#2352): the first full day refresh runs read the week riders face: CIV-1011 stage 4 reached main on
 * 2026-10-28 (73f03183e) with riderWeek on unless ATLAS_LEGACY_REFERENCE_DATE=1, which no workflow ever set (CIV-1105
 * removed it on 2026-11-18). pickRiderWeek's body is the same today as on 2026-10-28 (2fb8f88a1). A v1 save with no v2 sidecar, written by a refresh run on or after this
 * date (its processedAt), is re-read with that run's own anchor, so it reads the same week the save was written from.
 * Earlier saves stay as they are: the week they read can't be known for sure.
 */
export const RIDER_WEEK_REFRESH_FROM = '20261029';

/** The anchor a refresh run at `processedAt` read from, or null where it can't be known (before RIDER_WEEK_REFRESH_FROM). */
export function refreshRunAnchor(processedAt: unknown): string | null {
  if (typeof processedAt !== 'string') return null;
  const at = new Date(processedAt);
  if (Number.isNaN(at.getTime())) return null;
  const run = pipelineRunDateYmd(at);
  return run >= RIDER_WEEK_REFRESH_FROM ? serviceAnchor(run) : null;
}

export const REREAD_TICKET = 'CIV-4851';
export const REREAD_BACKUP_PREFIX = `history-v1-replaced/${REREAD_TICKET}/`;
/** CIV-5068: the field a re-read save carries (value REREAD_TICKET), so build-history knows it holds the map grade (historyGradeReread.ts). */
export const GRADE_REREAD_FIELD = 'gradeReread';

type Props = Record<string, unknown>;
export interface RebuiltFeature { properties: Props }
export type PeriodValues = Record<string, number | null | undefined>;

export type ChangeKind = 'longer' | 'shorter' | 'figureToNone' | 'noneToFigure';
export interface PeriodChange { period: string; old: number | null; new: number | null; kind: ChangeKind }

export interface FileReport {
  key: string;
  periodKey: string;
  routeKey: string;
  /** CIV-5068: 'marked' is a save whose figures already were the grade, written only to add the re-read mark. */
  status: 'changed' | 'marked' | 'unchanged' | 'skipped';
  reason?: string;
  old?: { headwayByPeriod: PeriodValues | null; trunkHeadwayByPeriod: PeriodValues | null };
  new?: { headwayByPeriod: PeriodValues | null; trunkHeadwayByPeriod: PeriodValues | null };
  changes?: PeriodChange[];
}

export interface PlannedChange { key: string; oldBody: string; newBody: string }

export interface SlugTotals {
  filesRead: number;
  reReadable: number;
  skipped: Record<string, number>;
  filesChanged: number;
  /** CIV-5068: of filesChanged, the files written only to add the re-read mark. */
  filesMarked: number;
  routePeriods: Record<ChangeKind, number>;
}

export interface RereadPlan {
  slug: string;
  totals: SlugTotals;
  files: FileReport[];
  backupPlan: Array<{ from: string; to: string }>;
  changes: PlannedChange[];
}

/** history/{slug}/{route}/{periodKey}.json: the route may hold slashes; latest.json and other shapes are not route files. */
export function parseV1Key(slug: string, key: string): { routeKey: string; periodKey: string } | null {
  const prefix = `history/${slug}/`;
  if (!key.startsWith(prefix) || !key.endsWith('.json')) return null;
  const rest = key.slice(prefix.length, -'.json'.length);
  const at = rest.lastIndexOf('/');
  if (at <= 0) return null;
  return { routeKey: rest.slice(0, at), periodKey: rest.slice(at + 1) };
}

const clean = (v: PeriodValues | undefined | null): PeriodValues | null => (v && typeof v === 'object' ? v : null);

/** Per-period comparison: a period left out of either side reads as no figure. */
export function diffPeriods(oldV: PeriodValues | null, newV: PeriodValues | null): PeriodChange[] {
  const out: PeriodChange[] = [];
  const keys = new Set([...Object.keys(oldV ?? {}), ...Object.keys(newV ?? {})]);
  for (const period of [...keys].sort()) {
    const o = oldV?.[period] ?? null;
    const n = newV?.[period] ?? null;
    if (o === n) continue;
    const kind: ChangeKind = o == null ? 'noneToFigure' : n == null ? 'figureToNone' : n > o ? 'longer' : 'shorter';
    out.push({ period, old: o, new: n, kind });
  }
  return out;
}

const sameValues = (a: PeriodValues | null, b: PeriodValues | null) => diffPeriods(a, b).length === 0;

/**
 * One saved file re-read from its period's rebuilt features: the builders' own calls (routeGradeByPeriod over the
 * route's Weekday features, kept as saved where no row stores a period value; historyListLowEndByPeriod over that).
 * The body keeps every other field and the file's own key order.
 */
export function rereadBody(body: string, routeKey: string, features: ReadonlyArray<RebuiltFeature>): { newBody: string; old: FileReport['old']; new: FileReport['new']; changes: PeriodChange[] } | { skip: string } {
  let saved: Record<string, unknown>;
  try { saved = JSON.parse(body) as Record<string, unknown>; } catch { return { skip: 'saved file is not valid JSON' }; }
  const weekday = features.map(f => f.properties).filter(p => p.day === 'Weekday' && historyRouteKey(p) === routeKey);
  if (weekday.length === 0) return { skip: 'no Weekday rows for the route in the rebuild' };
  const oldHw = clean(saved.headwayByPeriod as PeriodValues | undefined);
  const oldTrunk = clean(saved.trunkHeadwayByPeriod as PeriodValues | undefined);
  const hw = (routeGradeByPeriod(weekday) as HeadwayByPeriod | undefined) ?? (oldHw as HeadwayByPeriod | null) ?? undefined;
  const trunk = historyListLowEndByPeriod(weekday, hw);
  const newHw = (hw as PeriodValues | undefined) ?? null;
  const newTrunk = (trunk as PeriodValues | undefined) ?? null;
  const changes = diffPeriods(oldHw, newHw);
  const trunkChanged = !sameValues(oldTrunk, newTrunk);
  // CIV-5068: the save says it was re-read, so build-history no longer calls it read the older way; a save missing only the mark is written for it.
  const next: Record<string, unknown> = { ...saved, headwayByPeriod: newHw, [GRADE_REREAD_FIELD]: REREAD_TICKET };
  if (newTrunk) next.trunkHeadwayByPeriod = newTrunk; else delete next.trunkHeadwayByPeriod;
  const changed = changes.length > 0 || trunkChanged || saved[GRADE_REREAD_FIELD] !== REREAD_TICKET;
  return { newBody: changed ? JSON.stringify(next) : body, old: { headwayByPeriod: oldHw, trunkHeadwayByPeriod: oldTrunk }, new: { headwayByPeriod: newHw, trunkHeadwayByPeriod: newTrunk }, changes };
}

export interface PlanDeps {
  list(prefix: string): Promise<string[]>;
  get(key: string): Promise<string | null>;
  getBuffer(key: string): Promise<Buffer | null>;
  /** The live release's agency GeoJSON (atlas/{slug}.json), as the current-schedule builder reads it. */
  liveFeatures(slug: string): Promise<RebuiltFeature[] | null>;
  /** Rebuild a zip pinned as asked; throws on a processing failure. referenceDate is the date the processor really read. */
  rebuild(buf: Buffer, pin: PinnedRead): Promise<{ features: RebuiltFeature[]; referenceDate: string }>;
  feedHash(buf: Buffer): string;
  feedDates(buf: Buffer): Promise<{ feedStart?: string | null; feedExpiry?: string | null }>;
  concurrency?: number;
}

type PeriodSource = { features: RebuiltFeature[] } | { skip: string };

async function sourceForPeriod(deps: PlanDeps, slug: string, periodKey: string, currentPeriodKey: string | null, zips: string[], anchor: string | null = null): Promise<PeriodSource> {
  if (currentPeriodKey && periodKey === currentPeriodKey) {
    const live = await deps.liveFeatures(slug);
    return live ? { features: live } : { skip: 'current period: live release has no agency GeoJSON' };
  }
  const stem = (k: string) => k.slice(k.lastIndexOf('/') + 1, -'.zip'.length);
  const named = zips.filter(k => stem(k) === periodKey || stem(k).startsWith(`${periodKey}-`));
  if (named.length === 0) return { skip: 'no archived zip for the period' };
  const sidecarRaw = await deps.get(`history-v2/${slug}/${periodKey}.json`);
  if (sidecarRaw == null) {
    // CIV-5060: no sidecar; the save's own refresh run sets the week, where it is known for sure.
    if (!anchor) return { skip: 'no v2 sidecar to pin the read date' };
    if (named.length !== 1) return { skip: `${named.length} archived zips for the period` };
    const b = await deps.getBuffer(named[0]);
    if (!b) return { skip: 'zip download returned nothing' };
    const dates = await deps.feedDates(b);
    if (!dates.feedStart || !dates.feedExpiry || anchor < dates.feedStart || anchor > dates.feedExpiry) return { skip: 'refresh run outside the zip service dates' };
    try {
      return { features: (await deps.rebuild(b, { refDate: '', how: `rider week from the refresh run's anchor ${anchor}`, overrides: { serviceAnchor: anchor, usualWeek: true } })).features };
    } catch (error) { return { skip: `processing failed: ${error instanceof Error ? error.message : String(error)}` }; }
  }
  const sc = JSON.parse(sidecarRaw) as HistoryV2Sidecar & Record<string, unknown>;
  let buf: Buffer | null = null;
  if (sc.feedSha256) {
    for (const k of named) {
      const b = await deps.getBuffer(k);
      if (b && deps.feedHash(b) === sc.feedSha256) { buf = b; break; }
    }
    if (!buf) return { skip: 'no archived zip has the feed hash' };
  } else {
    if (named.length !== 1) return { skip: `${named.length} archived zips for the period` };
    buf = await deps.getBuffer(named[0]);
    if (!buf) return { skip: 'zip download returned nothing' };
    const dates = await deps.feedDates(buf);
    if (!dates.feedStart || !dates.feedExpiry || sc.refDate < dates.feedStart || sc.refDate > dates.feedExpiry) return { skip: 'refDate outside the zip service dates' };
  }
  const pin = pinnedReadFor(sc);
  let read: Awaited<ReturnType<PlanDeps['rebuild']>>;
  try { read = await deps.rebuild(buf, pin); } catch (error) { return { skip: `processing failed: ${error instanceof Error ? error.message : String(error)}` }; }
  if (read.referenceDate !== pin.refDate) return { skip: 'not pinnable (the read picked another date)' };
  if (!sc.feedSha256) {
    const keys = new Set(read.features.map(f => historyRouteKey(f.properties)).filter((k): k is string => !!k));
    if (routeKeyMismatch(sc, keys).length) return { skip: 'route keys differ from the published sidecar' };
  }
  return { features: read.features };
}

/** Plan the re-read of every v1 file of one slug (or one period). Reads only. */
export async function planReread(deps: PlanDeps, slug: string, opts: { currentPeriodKey?: string | null; period?: string } = {}): Promise<RereadPlan> {
  const all = (await deps.list(`history/${slug}/`)).map(key => ({ key, parsed: parseV1Key(slug, key) })).filter((x): x is { key: string; parsed: { routeKey: string; periodKey: string } } => x.parsed != null).sort((a, b) => a.key.localeCompare(b.key));
  const files = opts.period ? all.filter(f => f.parsed.periodKey === opts.period) : all;
  const zips = (await deps.list(`gtfs/archive/${slug}/`)).filter(k => k.endsWith('.zip')).sort();
  const sources = new Map<string, PeriodSource>();
  for (const periodKey of [...new Set(files.map(f => f.parsed.periodKey))]) {
    sources.set(periodKey, await sourceForPeriod(deps, slug, periodKey, opts.currentPeriodKey ?? null, zips));
  }
  // CIV-5060: a period with no sidecar is read once per refresh run its saves came from (each save's processedAt).
  const bodies = new Map<string, string | null>();
  const runSources = new Map<string, PeriodSource>();
  const sourceFor = async (f: { key: string; parsed: { periodKey: string } }): Promise<PeriodSource> => {
    const src = sources.get(f.parsed.periodKey)!;
    if (!('skip' in src) || src.skip !== 'no v2 sidecar to pin the read date') return src;
    if (!bodies.has(f.key)) bodies.set(f.key, await deps.get(f.key));
    const body = bodies.get(f.key);
    let anchor: string | null = null;
    try { anchor = body ? refreshRunAnchor((JSON.parse(body) as { processedAt?: unknown }).processedAt) : null; } catch { anchor = null; }
    if (!anchor) return src;
    const k = `${f.parsed.periodKey}|${anchor}`;
    if (!runSources.has(k)) runSources.set(k, await sourceForPeriod(deps, slug, f.parsed.periodKey, opts.currentPeriodKey ?? null, zips, anchor));
    return runSources.get(k)!;
  };
  const reports: FileReport[] = [];
  const changes: PlannedChange[] = [];
  for (const f of files) {
    const base = { key: f.key, periodKey: f.parsed.periodKey, routeKey: f.parsed.routeKey };
    const src = await sourceFor(f);
    if ('skip' in src) { reports.push({ ...base, status: 'skipped', reason: src.skip }); continue; }
    const body = bodies.has(f.key) ? bodies.get(f.key)! : await deps.get(f.key);
    if (body == null) { reports.push({ ...base, status: 'skipped', reason: 'listed but missing' }); continue; }
    if (!src.features.some(x => historyRouteKey(x.properties) === f.parsed.routeKey)) { reports.push({ ...base, status: 'skipped', reason: 'route key not in the rebuild' }); continue; }
    const r = rereadBody(body, f.parsed.routeKey, src.features);
    if ('skip' in r) { reports.push({ ...base, status: 'skipped', reason: r.skip }); continue; }
    const changed = r.newBody !== body;
    const marked = changed && r.changes.length === 0 && sameValues(r.old?.trunkHeadwayByPeriod ?? null, r.new?.trunkHeadwayByPeriod ?? null);
    reports.push({ ...base, status: marked ? 'marked' : changed ? 'changed' : 'unchanged', old: r.old, new: r.new, changes: r.changes });
    if (changed) changes.push({ key: f.key, oldBody: body, newBody: r.newBody });
  }
  const skipped: Record<string, number> = {};
  for (const r of reports) if (r.status === 'skipped') skipped[r.reason!] = (skipped[r.reason!] ?? 0) + 1;
  const routePeriods: Record<ChangeKind, number> = { longer: 0, shorter: 0, figureToNone: 0, noneToFigure: 0 };
  for (const r of reports) for (const c of r.changes ?? []) routePeriods[c.kind]++;
  return {
    slug,
    totals: {
      filesRead: reports.length,
      reReadable: reports.filter(r => r.status !== 'skipped').length,
      skipped,
      filesChanged: changes.length,
      filesMarked: reports.filter(r => r.status === 'marked').length,
      routePeriods,
    },
    files: reports,
    backupPlan: changes.map(c => ({ from: c.key, to: `${REREAD_BACKUP_PREFIX}${c.key}` })),
    changes,
  };
}

/** The slice of the private archive bucket the write uses. get returns null for a missing key. */
export interface ArchiveStore {
  get(key: string): Promise<string | null>;
  put(key: string, body: string): Promise<void>;
}

/**
 * The only writer. Refuses unless ATLAS_HISTORY_V2=1 and the ticket is CIV-4851. Phase 1 copies every changed file to
 * history-v1-replaced/CIV-4851/<original key> and reads each copy back; any failure stops the run before anything is
 * overwritten. Phase 2 overwrites, re-checking each file still holds the body that was planned from; the first failure stops.
 */
export async function applyReread(store: ArchiveStore, changes: ReadonlyArray<PlannedChange>, ticket: string, env: Record<string, string | undefined>, log: (l: string) => void = () => {}): Promise<{ backedUp: number; written: number }> {
  if (ticket !== REREAD_TICKET) throw new Error(`--write refused: the ticket must be ${REREAD_TICKET}, got '${ticket}'`);
  if (env.ATLAS_HISTORY_V2 !== '1') throw new Error('--write refused: ATLAS_HISTORY_V2=1 is required');
  let backedUp = 0;
  for (const c of changes) {
    const to = `${REREAD_BACKUP_PREFIX}${c.key}`;
    await store.put(to, c.oldBody);
    if ((await store.get(to)) !== c.oldBody) throw new Error(`backup read-back differs for ${to}; nothing was overwritten`);
    backedUp++;
  }
  log(`backed up ${backedUp} file(s) under ${REREAD_BACKUP_PREFIX}`);
  let written = 0;
  for (const c of changes) {
    if ((await store.get(c.key)) !== c.oldBody) throw new Error(`${c.key} changed since it was planned; stopped after ${written} write(s)`);
    await store.put(c.key, c.newBody);
    written++;
  }
  log(`overwrote ${written} file(s)`);
  return { backedUp, written };
}

export function summaryMarkdown(plan: RereadPlan): string {
  const t = plan.totals;
  return [
    `### ${plan.slug} (v1 re-read, ${REREAD_TICKET})`,
    `- Files read: ${t.filesRead}; re-readable: ${t.reReadable}; files that change: ${t.filesChanged} (${t.filesMarked} only to add the re-read mark)`,
    `- Route-periods: ${t.routePeriods.longer} longer, ${t.routePeriods.shorter} shorter, ${t.routePeriods.figureToNone} figure to none, ${t.routePeriods.noneToFigure} none to figure`,
    ...Object.entries(t.skipped).sort().map(([k, v]) => `- skipped, ${k}: ${v}`),
    '',
  ].join('\n');
}

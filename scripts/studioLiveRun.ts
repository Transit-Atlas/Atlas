/**
 * The pure rules of Studio's daily Live run (CIV-2077): where a run's files go, when an agency's new build replaces its
 * last one, the pointer Studio reads, and which old runs can go. scripts/studio/studio-live-cloud.ts writes; scripts/studio-
 * live-sync.ts reads.
 */
import { LIVE_MIN_HEALTHY_DAYS_PER_WEEK } from '../shared/rules/live';
import type { LiveV3 } from '../shared/liveDashboard';
import type { StoredPart } from '../shared/storedText';

/** The one file that says which run each agency's Studio Live files are in. Written last, in one write. */
export const STUDIO_LIVE_POINTER = 'studio-live/current.json';
/** Runs kept after a switch even when nothing points at them, so one can be pointed back to by hand. */
export const STUDIO_LIVE_KEEP_RUNS = 3;

export const studioLiveRunPrefix = (runId: string) => `studio-live/runs/${runId}/`;

/** One joined object: where each of its files ends, in bytes. With `br`, each file in it is compressed on its own (CIV-7760). */
export interface StudioLivePack { file: string; ends: number[]; br?: true }

/** The most one joined object holds, so the job never keeps more than this in memory for an upload. */
const PACK_MAX_BYTES = 64 * 1024 * 1024;

/**
 * CIV-7705: an agency's files joined, a few objects in place of about 250. A reader asks for one file's bytes, so opening
 * one takes one read of the same size as before.
 */
export function* packStudioFiles(files: Iterable<{ body: Uint8Array; br?: boolean }>, max = PACK_MAX_BYTES): Generator<{ pack: StudioLivePack; body: Buffer }> {
  let bodies: Uint8Array[] = [], ends: number[] = [], br = false, n = 0;
  const done = () => { const out = { pack: { file: `pack-${++n}.bin`, ends, ...(br ? { br: true as const } : {}) }, body: Buffer.concat(bodies) }; bodies = []; ends = []; return out; };
  for (const f of files) {
    const end = ends.at(-1) ?? 0;
    if (ends.length && (end + f.body.length > max || br !== !!f.br)) yield done();
    br = !!f.br;
    bodies.push(f.body);
    ends.push((ends.at(-1) ?? 0) + f.body.length);
  }
  if (ends.length) yield done();
}

/** Each of an agency's files by name, with the object it is in. */
export function studioFilePlaces(a: Pick<StudioLiveAgency, 'files' | 'packs'>): Map<string, { file: string; part?: StoredPart }> {
  if (!a.packs) return new Map(a.files.map(f => [f, { file: f }]));
  const places = a.packs.flatMap(p => p.ends.map((end, i) => ({ file: p.file, part: { offset: p.ends[i - 1] ?? 0, length: end - (p.ends[i - 1] ?? 0), ...(p.br ? { br: true as const } : {}) } })));
  if (places.length !== a.files.length) throw new Error(`The pointer names ${a.files.length} files, and its joined ones hold ${places.length}.`);
  return new Map(a.files.map((f, i) => [f, places[i]]));
}

export interface StudioLiveAgency {
  /** The run that holds this agency's files. */
  run: string;
  builtAt: string;
  /** File names under `studio-live/runs/<run>/<slug>/`. */
  files: string[];
  /** CIV-7705: the run's files joined into a few, in the order of `files`. Without it each is an object of its own. */
  packs?: StudioLivePack[];
  thisWeekGoodDays: number;
  lastWeekGoodDays: number;
}

/**
 * CIV-5681: how many of a run's failed agencies had built before (are in the previous pointer). The "Today's refresh is done" step
 * goes red on these only: an agency that never built (GRT, Atlas-Internal#1804: its live trips match no stored timetable)
 * doesn't make the day's later scheduled runs rebuild everything, while TTC, built before, failing still does.
 */
export function failedBuiltBefore(failed: readonly string[], previous: Pick<StudioLivePointer, 'agencies'> | null | undefined): number {
  return failed.filter(slug => !!previous?.agencies[slug]).length;
}

export interface StudioLivePointer {
  generatedAt: string;
  agencies: Record<string, StudioLiveAgency>;
}

/** An agency's good days in each week: the dates any of its routes counted as good (Live's healthyDates). */
export function goodDaysByWeek(v3s: ReadonlyArray<LiveV3 | undefined>): { thisWeek: number; lastWeek: number } {
  const thisWeek = new Set<string>(), lastWeek = new Set<string>();
  for (const v3 of v3s) {
    for (const d of v3?.weekly?.thisWeek.healthyDates ?? []) thisWeek.add(d);
    for (const d of v3?.weekly?.lastWeek.healthyDates ?? []) lastWeek.add(d);
  }
  return { thisWeek: thisWeek.size, lastWeek: lastWeek.size };
}

/**
 * Whether a new build replaces the agency's files: each week needs LIVE_MIN_HEALTHY_DAYS_PER_WEEK good days. An agency
 * with nothing built before needs only this week, so a city that has recorded one good week still gets its files.
 * CIV-4066 (#2177): so does one whose last build had only this week (a city in its first two weeks of recording): the new
 * build can't be thinner than that one, and requiring last week froze its files for up to a week.
 */
export function acceptStudioLiveBuild(weeks: { thisWeek: number; lastWeek: number }, previous: Pick<StudioLiveAgency, 'lastWeekGoodDays'> | null | undefined): boolean {
  if (weeks.thisWeek < LIVE_MIN_HEALTHY_DAYS_PER_WEEK) return false;
  const previousHadLastWeek = !!previous && previous.lastWeekGoodDays >= LIVE_MIN_HEALTHY_DAYS_PER_WEEK;
  return !previousHadLastWeek || weeks.lastWeek >= LIVE_MIN_HEALTHY_DAYS_PER_WEEK;
}

/** The new pointer: rebuilt agencies point at this run; every other agency keeps its previous entry. */
export function nextStudioLivePointer(
  previous: StudioLivePointer | null,
  runId: string,
  now: string,
  rebuilt: Record<string, Omit<StudioLiveAgency, 'run' | 'builtAt'>>,
): StudioLivePointer {
  const agencies: Record<string, StudioLiveAgency> = { ...(previous?.agencies ?? {}) };
  for (const [slug, a] of Object.entries(rebuilt)) agencies[slug] = { run: runId, builtAt: now, ...a };
  return { generatedAt: now, agencies };
}

/**
 * Keys under studio-live/runs/ that can go: those of runs the pointer does not name, except the newest
 * STUDIO_LIVE_KEEP_RUNS of them. Run ids sort by age (GitHub run ids grow; a local id is a timestamp).
 */
export function runsToPrune(keys: readonly string[], pointer: StudioLivePointer): string[] {
  const runOf = (k: string) => k.match(/^studio-live\/runs\/([^/]+)\//)?.[1];
  const used = new Set(Object.values(pointer.agencies).map(a => a.run));
  const unused = [...new Set(keys.map(runOf).filter((r): r is string => !!r && !used.has(r)))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const drop = new Set(unused.slice(0, Math.max(0, unused.length - STUDIO_LIVE_KEEP_RUNS)));
  return keys.filter(k => drop.has(runOf(k) ?? ''));
}

/**
 * CIV-5681: a failure's stage in one short word for the public log (the text before any ':'), never the detail, which can
 * name an agency (#1811).
 */
export const failedStageWord = (stage: string): string => stage.split(':')[0].trim().slice(0, 40) || 'analysis';

/**
 * CIV-6543: how many agencies had each outcome, from lines "<agency>: <outcome> (<detail>)", for the public log: no agency and no detail,
 * which can name one (#1811).
 */
export function outcomeCounts(lines: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const l of lines) { const o = l.slice(l.indexOf(':') + 1).replace(/\s*\([^]*$/, '').split(':').slice(0, 2).join(':').trim(); counts.set(o, (counts.get(o) ?? 0) + 1); }
  return [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([o, n]) => `${o}: ${n}`);
}

/**
 * CIV-5681: the public log's line for the agencies kept on a thin week (good days this week / last week, no names, sorted)
 * and the failures by stage, so a run shows how far a kept agency is from the bar without the private log.
 */
export function keptCountsLine(keptGoodDays: readonly string[], failedStages: ReadonlyMap<string, number>): string {
  const kept = keptGoodDays.length ? [...keptGoodDays].sort().join(', ') : 'none';
  const failed = failedStages.size ? [...failedStages].sort((a, b) => a[0].localeCompare(b[0])).map(([s, n]) => `${s} ${n}`).join(', ') : 'none';
  return `Studio Live: thin-week agencies' good days (this week/last week; bar ${LIVE_MIN_HEALTHY_DAYS_PER_WEEK}): ${kept}; failures by stage: ${failed}.`;
}

/**
 * CIV-5681: the private log as kept in the private bucket, with every secret taken out: the value of each environment
 * variable whose name says key, secret, token or password (8 characters or more), and any api_key / token / key query
 * value in a URL (511's feeds put the key in the URL). Names and stacks stay.
 */
export function withoutSecrets(text: string, env: Readonly<Record<string, string | undefined>>): string {
  let out = text;
  for (const [name, value] of Object.entries(env)) {
    if (value && value.length >= 8 && /KEY|SECRET|TOKEN|PASSWORD/i.test(name)) out = out.split(value).join('[redacted]');
  }
  return out.replace(/([?&](?:api_?key|key|token|access_token)=)[^&\s"']+/gi, '$1[redacted]');
}

/** CIV-6350: what the TTC lane (scripts/studio/studio-live-ttc.ts) hands back: its folders and each route's analysis file. */
export interface TtcLaneResult { outDir: string; feedDirs: string[]; routes: Array<[route: string, file: string]> }
export function ttcLaneResult(a: { outDir: string; feedDirs: string[]; routes: ReadonlyMap<string, { file: string }> }): TtcLaneResult {
  return { outDir: a.outDir, feedDirs: a.feedDirs, routes: [...a.routes].map(([route, r]) => [route, r.file]) };
}
/** The lane's outcome as the parent reads it: what it built, or the stage it failed at (a missing file is a failed analysis). */
export function readTtcLaneResult(text: string | null): TtcLaneResult | { failed: string; stack?: string } {
  if (!text) return { failed: 'analysis', stack: 'the TTC lane wrote no result' };
  const r = JSON.parse(text) as TtcLaneResult | { failed: string; stack?: string };
  return 'failed' in r ? r : { outDir: r.outDir, feedDirs: r.feedDirs, routes: r.routes };
}

/**
 * CIV-6350: the most good days an agency's newest week can have, before any of it is analysed: its recordings count
 * only from `recordedFrom` (liveRecordedFrom; CIV-6311), and the newest week ends on the last full service day, the
 * day before `today` (the fetch cuts today at the service day's start). Null when every day of the window can count.
 * Below LIVE_MIN_HEALTHY_DAYS_PER_WEEK the build is kept whatever the analysis finds (acceptStudioLiveBuild), so it is
 * not analysed (GRT, 2026-12-17: 2 days possible).
 */
export function goodDaysCeiling(recordedFrom: string | null, today: string): number | null {
  if (!recordedFrom) return null;
  const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${recordedFrom}T12:00:00Z`)) / 86400_000);
  return Math.max(0, days);
}
/** Whether the ceiling alone keeps the agency's last files (the newest week can't reach the bar). */
export const cannotReachGoodDays = (ceiling: number | null): boolean => ceiling != null && ceiling < LIVE_MIN_HEALTHY_DAYS_PER_WEEK;
/**
 * CIV-6363: each agency Studio's run analysed in full (scripts/studio/studio-live-cloud.ts writes it to <work>/analysed.json),
 * for the hosted MCP's Live build on the same runner (mcp/releaseLivePrivate.ts --analysed): the output folder, each
 * route_id's route number, and each route's analysis file and when it was made.
 */
export type StudioAnalysed = Record<string, { outDir: string; shortOf: Array<[routeId: string, route: string]>; routes: Array<[route: string, file: string, generatedAt: string | undefined]> }>;
export function studioAnalysedEntry(a: { outDir: string; shortOf: ReadonlyMap<string, string>; routes: ReadonlyMap<string, { file: string; generatedAt?: string }> }): StudioAnalysed[string] {
  return { outDir: a.outDir, shortOf: [...a.shortOf], routes: [...a.routes].map(([route, r]) => [route, r.file, r.generatedAt]) };
}
/** The file as the MCP build reads it; anything unreadable is treated as nothing analysed (it then analyses every agency). */
export function readStudioAnalysed(text: string): StudioAnalysed {
  try {
    const r = JSON.parse(text) as unknown;
    return r && typeof r === 'object' && !Array.isArray(r) ? r as StudioAnalysed : {};
  } catch { return {}; }
}

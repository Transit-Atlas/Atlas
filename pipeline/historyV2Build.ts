/**
 * Build-time rules for History snapshots (pure; build-history.ts only calls these).
 *
 *  - join legacy per-route change files and v2 sidecar entries by period key
 *  - drop invalid snapshots (empty/unparseable label, bad refDate/year, dated after the build month)
 *  - order by real date, then keep one snapshot per route per year (CIV-5110: an opted-in agency also keeps the
 *    year's other schedule changes, marked scheduleChange)
 */
import type { HeadwayByPeriod, PeriodKey } from '../shared/config.js';
import { yearOfRefDate, type HistorySnapshotV2, type HistoryV2SidecarRoute } from '../shared/historyV2.js';
import type { HolidayPeriodDrop, RepickedPeriod } from './historyRefQuality.js';
import { afterBuildMonth, getPeriodKeySortValue, labelFromRefDate, parsePeriodKey } from './historyPeriods.js';
import type { ShapeGap } from './historyShapes.js';
import { anchorDistance, type ScheduleChangeHistory } from '../shared/historyScheduleChanges.js';

export interface ArchiveChange {
  periodKey: string;
  headway?: number;
  routeLongName?: string;
  label?: string;
  headwayByPeriod?: HeadwayByPeriod;
  /** CIV-555: the route's shared-stretch value when better than the headline (historyListLowEnd), and per period. */
  trunkHeadway?: number;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
  /** CIV-471: the weekday periods the route ran no trip at all (absent: unknown). */
  noTripPeriods?: PeriodKey[];
  geometry?: unknown;
  processedAt?: string;
  /** CIV-5068: the save holds the CIV-4851 re-read's map grade (historyGradeReread.ts). */
  gradeReread?: true;
}

export interface BuiltSnapshot {
  periodKey: string;
  label: string;
  year: number;
  /**
   * null only for a weekend-only snapshot (see BuildOptions.weekendOnlyRoute) or a limited reading (v2.rep.lim, CIV-5952):
   * the weekday value is blank or "limited", never 0.
   */
  weekdayHeadwayMin: number | null;
  headwayByPeriod?: HeadwayByPeriod;
  /** CIV-555: the shared-stretch value, so History can headline "every 8–60" as the live card does. */
  trunkHeadwayMin?: number;
  trunkHeadwayByPeriod?: HeadwayByPeriod;
  noTripPeriods?: PeriodKey[];
  geometry?: unknown;
  v2?: HistorySnapshotV2;
  /** CIV-4851: read the older way (a pre-v2 change file, or a sidecar without `reading`); History says so. */
  olderReading?: true;
  processedAt?: string;
  /** CIV-5110: an extra reading at a schedule change (not the year's main reading); published as scheduleChanges. */
  scheduleChange?: true;
  /**
   * CIV-5952: the year's own reading is this limited one; the snapshot holding it is another period's number. Never
   * published: applyLimitedReadings swaps it in once the build has decided which years the route shows.
   */
  limitedReading?: BuiltSnapshot;
  /** CIV-5952: after that swap, this number stays as a schedule change (an every-schedule-change agency's dense year). */
  keepAsScheduleChange?: true;
}

export type DropReason =
  | 'empty label'
  | 'unparseable label'
  | 'bad refDate'
  | 'bad year'
  | 'after build year'
  | 'after build month'
  | 'no weekday headline';

export interface DropRecord { slug: string; route: string; label: string; reason: DropReason }

export interface BuildReport {
  drops: DropRecord[];
  /** Same-year snapshots whose headlines disagreed by more than 25% (the later was kept). */
  yearDisagreements: Array<{ slug: string; route: string; year: number }>;
  superseded: number;
  mixedMethodRoutes: string[];
  /** Report-only visibility checks per agency (see visibilityCheck); nothing here changes a snapshot. */
  visibility: AgencyVisibility[];
  /** Sidecar periods left out whole because their reference date is a holiday-week date. */
  droppedHolidayPeriods: HolidayPeriodDrop[];
  /** Sidecar periods the v2 backfill read at a normal week of the same feed instead of a holiday or split week (kept, with the new date). */
  repickedPeriods: RepickedPeriod[];
  /** Years whose routes lack real shape lines (CIV-843). */
  shapeGaps: ShapeGap[];
  /**
   * CIV-5952: route-years whose reading is limited (published as "limited", never another period's number). Before
   * CIV-5952 a limited reading was dropped and the year showed another period's value.
   */
  limitedYears: Array<{ slug: string; route: string; year: number; refDate: string }>;
}

export function newBuildReport(): BuildReport {
  return { drops: [], yearDisagreements: [], superseded: 0, mixedMethodRoutes: [], visibility: [], droppedHolidayPeriods: [], repickedPeriods: [], shapeGaps: [], limitedYears: [] };
}

export interface VisibilitySpike { route: string; label: string; year: number; value: number; prev: number; next: number }

export interface AgencyVisibility {
  slug: string;
  /** (a) current routes with no kept snapshot in the last 5 years. */
  currentWithoutRecentSnapshot: string[];
  /** (b) history keys that match no current route (candidate split or renumbered keys). */
  oldKeysWithoutCurrentMatch: string[];
  /** (c) weekday value >= 5x both the previous and the next kept snapshot. */
  spikes: VisibilitySpike[];
  /** One entry per configured supplemental feed (e.g. rail). Empty when the agency has none. */
  supplementalFeeds: SupplementalVisibility[];
  /** Plain-language lines for the build log, one per excluded supplemental feed. */
  supplementalNotes: string[];
}

export interface SupplementalVisibility {
  url: string;
  includedInHistory: boolean;
  /** Earliest sidecar period that holds routes from this feed; null when none does. */
  firstSnapshot: string | null;
}

/** What the build knows about an agency's supplemental feeds. */
export interface SupplementalInput {
  /** supplementalFeedUrls from the agency config (public/data/index.json). */
  urls: string[];
  /** Sidecar facts: feed url -> period keys of sidecars that list routes from it. */
  sidecarPeriodsByUrl?: Record<string, string[]>;
}

export const SPIKE_FACTOR = 5;
export const RECENT_YEARS = 5;

/**
 * Report-only: never drops, hides or edits a snapshot.
 * `history` is route key -> kept snapshots (ascending); `currentKeys` are the routes of the
 * newest feed; `resolves(key)` says whether an old key maps to a current route (aliases
 * included), defaulting to an exact key match.
 */
export function visibilityCheck(
  slug: string,
  history: Record<string, Array<{ label: string; year: number; weekdayHeadwayMin: number | null }>>,
  currentKeys: string[],
  buildYear: number,
  resolves: (key: string) => boolean = k => currentKeys.includes(k),
  supplemental?: SupplementalInput,
): AgencyVisibility {
  const current = new Set(currentKeys);
  const recent = new Set<string>();
  const spikes: VisibilitySpike[] = [];
  for (const [route, snaps] of Object.entries(history)) {
    if (snaps.some(s => s.year > buildYear - RECENT_YEARS)) recent.add(route);
    for (let i = 1; i < snaps.length - 1; i++) {
      const v = snaps[i].weekdayHeadwayMin, a = snaps[i - 1].weekdayHeadwayMin, b = snaps[i + 1].weekdayHeadwayMin;
      if (v == null || a == null || b == null) continue; // a blank (weekend-only) weekday value has no spike
      if (v >= SPIKE_FACTOR * a && v >= SPIKE_FACTOR * b) {
        spikes.push({ route, label: snaps[i].label, year: snaps[i].year, value: v, prev: a, next: b });
      }
    }
  }
  const cmp = (x: string, y: string) => x.localeCompare(y, undefined, { numeric: true });
  const supplementalFeeds: SupplementalVisibility[] = (supplemental?.urls ?? []).map(url => {
    const periods = [...(supplemental?.sidecarPeriodsByUrl?.[url] ?? [])].sort((a, b) => getPeriodKeySortValue(a) - getPeriodKeySortValue(b));
    return { url, includedInHistory: periods.length > 0, firstSnapshot: periods[0] ?? null };
  });
  // The data does not say which current routes belong to a feed, so an excluded feed lists the
  // current routes that have no history at all (it can include bus routes new to the feed).
  const noHistory = [...current].filter(k => !(history[k]?.length)).sort(cmp);
  const supplementalNotes = supplementalFeeds.filter(f => !f.includedInHistory).map(f =>
    `${slug}: supplemental feed (${f.url}) not in History: ${noHistory.length} current routes have no history${noHistory.length ? ` (${noHistory.join(', ')})` : ''}`);
  return {
    slug,
    supplementalFeeds,
    supplementalNotes,
    currentWithoutRecentSnapshot: [...current].filter(k => !recent.has(k)).sort(cmp),
    oldKeysWithoutCurrentMatch: Object.keys(history).filter(k => !resolves(k)).sort(cmp),
    spikes,
  };
}

const MIN_YEAR = 1990;

/** Why a candidate cannot be published, or null when it is fine. */
export function invalidReason(label: string, year: number, v2: HistorySnapshotV2 | undefined, buildYear: number, buildYm = buildYear * 100 + 12): DropReason | null {
  if (v2 && yearOfRefDate(v2.refDate) == null) return 'bad refDate';
  if (!label || !label.trim()) return 'empty label';
  if (!/(?:19|20)\d{2}/.test(label)) return 'unparseable label';
  if (!Number.isInteger(year) || year < MIN_YEAR) return 'bad year';
  if (year > buildYear) return 'after build year';
  // A month that has not happened yet (CIV-1124: "Dec 2026" read in Oct 2026).
  if (afterBuildMonth(label, year, buildYm)) return 'after build month';
  return null;
}

/** When an old change file was written (its processedAt), as a year and label; null if unknown or after the build month. */
function readDate(processedAt: string | undefined, buildYm: number): { year: number; label: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(processedAt ?? '');
  if (!m) return null;
  const year = Number(m[1]);
  const label = labelFromRefDate(`${m[1]}${m[2]}${m[3]}`);
  return label && !afterBuildMonth(label, year, buildYm) ? { year, label } : null;
}

export interface Candidate {
  periodKey: string;
  change?: ArchiveChange;
  v2?: HistoryV2SidecarRoute & { refDate: string; olderReading?: true };
}

/** Real-date sort key: refDate when known, else the period key's date. */
export function effectiveDate(c: { v2?: { refDate: string }; periodKey: string }): number {
  const ref = c.v2 ? Number(c.v2.refDate) : NaN;
  return Number.isFinite(ref) ? ref : getPeriodKeySortValue(c.periodKey);
}

/**
 * Join change files and sidecar entries that share a period key into one candidate each
 * (sidecar keyed by period key, not label).
 */
export function joinCandidates(changes: ArchiveChange[], sidecar: Array<{ periodKey: string; v2: HistoryV2SidecarRoute & { refDate: string; olderReading?: true } }>): Candidate[] {
  const byPeriod = new Map<string, Candidate>();
  for (const c of changes) byPeriod.set(c.periodKey, { periodKey: c.periodKey, change: c });
  for (const s of sidecar) {
    const cur = byPeriod.get(s.periodKey);
    if (cur) cur.v2 = s.v2; else byPeriod.set(s.periodKey, { periodKey: s.periodKey, v2: s.v2 });
  }
  return [...byPeriod.values()];
}

function disagree(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return false;
  return Math.abs(a - b) / Math.min(a, b) > 0.25;
}

export interface BuildOptions {
  /**
   * True only for a route that takes just the weekend part of a day-type split (config alias with
   * days: 'weekend'). Then a v2 candidate with a Saturday or Sunday value and no weekday number is kept
   * with a blank weekday value instead of being dropped as 'no weekday headline'. Every other route
   * (the default) drops a candidate with no weekday number exactly as before.
   */
  weekendOnlyRoute?: boolean;
  /**
   * CIV-5110: the agency keeps a reading at every schedule change (shared/historyScheduleChanges.ts). From sinceYear, a
   * year's main reading is the sidecar period nearest anchorMmdd and the year's other sidecar periods are returned too,
   * marked scheduleChange, instead of being superseded. Absent (every other agency): one snapshot per year as before.
   */
  everyScheduleChange?: ScheduleChangeHistory;
  /** CIV-1124: the build's year and month (YYYYMM); a snapshot dated after it is left out. Default: December of buildYear. */
  buildYm?: number;
}

/**
 * Candidates -> published snapshots, ascending by real date, one per year (plus, for an agency in
 * HISTORY_EVERY_SCHEDULE_CHANGE, its other sidecar periods marked scheduleChange; CIV-5110). Winner of a
 * year is a sidecar snapshot over an old change file (CIV-1962), then the latest refDate
 * (when both have one), else the latest period key, then processedAt.
 */
export function buildRouteSnapshots(
  slug: string,
  route: string,
  candidates: Candidate[],
  buildYear: number,
  report: BuildReport,
  opts: BuildOptions = {},
): BuiltSnapshot[] {
  const buildYm = opts.buildYm ?? buildYear * 100 + 12;
  const valid: BuiltSnapshot[] = [];
  /** CIV-5952: limited readings, in the pick only so that no other period's number stands in for them. */
  const limitedReadings = new Set<BuiltSnapshot>();
  let usedV1 = false;
  let usedV2 = false;
  for (const c of candidates) {
    const v2 = c.v2 ? { refDate: c.v2.refDate, key: route, rep: c.v2.rep, sat: c.v2.sat, sun: c.v2.sun, flag: c.v2.flag } : undefined;
    if (v2) { for (const k of ['sat', 'sun', 'flag'] as const) if (v2[k] === undefined) delete v2[k]; }
    const parsed = parsePeriodKey(c.periodKey);
    // An old change file is keyed by its feed's END date (refresh.ts), so a timetable still running
    // that ends after this month read as a future date: dropped when the year was later (CIV-394: AC
    // Transit "Apr 2027"), or shown as a month that has not happened yet (CIV-1124: "Dec 2026" in
    // Oct 2026). Such a file is dated by when it was read, while the timetable was running.
    const read = !v2 && afterBuildMonth(parsed.label, parsed.year, buildYm) ? readDate(c.change?.processedAt, buildYm) : null;
    const year = v2 ? (yearOfRefDate(v2.refDate) ?? NaN) : read ? read.year : parsed.year;
    const label = read ? read.label : c.change?.label ?? (v2 ? (labelFromRefDate(v2.refDate) ?? '') : parsed.label);
    const reason = invalidReason(label, year, v2, buildYear, buildYm);
    if (reason) { report.drops.push({ slug, route, label, reason }); continue; }
    // A v2 value is the representative; a limited or blank route has no number and is never
    // backfilled from the fastest pattern in the old change file.
    const h = v2 ? v2.rep.h : c.change?.headway;
    const weekendOnly = h == null && opts.weekendOnlyRoute === true && v2 !== undefined
      && [v2.sat, v2.sun].some(d => d !== undefined && !('none' in d));
    // CIV-5952 (Ryan, 2026-12-15, accuracy first): a limited reading stays in the year's pick and reads "limited". Dropping
    // it let another period's number speak for the year (Spokane 124 in 2025 showed January's every 24), which no rule approved.
    const limited = h == null && v2?.rep.lim === true;
    if (h == null && !weekendOnly && !limited) { report.drops.push({ slug, route, label, reason: 'no weekday headline' }); continue; }
    if (v2) usedV2 = true; else usedV1 = true;
    const snapshot: BuiltSnapshot = {
      periodKey: c.periodKey,
      label,
      year,
      weekdayHeadwayMin: h ?? null,
      headwayByPeriod: v2 ? v2.rep.p : c.change?.headwayByPeriod,
      ...(() => { const t = v2 ? v2.rep.t : c.change?.trunkHeadway; return t != null && h != null && t < h ? { trunkHeadwayMin: t } : {}; })(),
      ...(() => { const tp = v2 ? v2.rep.tp : c.change?.trunkHeadwayByPeriod; return tp ? { trunkHeadwayByPeriod: tp } : {}; })(),
      // Route-level, read from the same feed as the sidecar, so it holds for either source (CIV-471). A period with no
      // change file takes it from the sidecar, where the add-only backfill records it (CIV-1850).
      ...(() => { const nt = c.change?.noTripPeriods ?? c.v2?.noTripPeriods; return nt ? { noTripPeriods: nt } : {}; })(),
      geometry: c.change?.geometry,
      v2,
      // CIV-5068 (Atlas#2355): a v1 save the CIV-4851 re-read left holding the map grade is not read the older way; a sidecar's
      // own mark still decides where the figures come from the sidecar.
      ...((!v2 && !c.change?.gradeReread) || c.v2?.olderReading ? { olderReading: true as const } : {}),
      processedAt: c.change?.processedAt,
    };
    valid.push(snapshot);
    if (limited && !weekendOnly) limitedReadings.add(snapshot);
  }
  if (usedV1 && usedV2) report.mixedMethodRoutes.push(`${slug}/${route}`);

  const rank = (s: BuiltSnapshot) => effectiveDate({ v2: s.v2, periodKey: s.periodKey });
  const later = (a: BuiltSnapshot, b: BuiltSnapshot): boolean => {
    // CIV-1962: within a year a sidecar snapshot beats an old change file. A change file is keyed by its feed's end date,
    // so its period key says nothing about when it ran: MBTA's 20260905 and 20261212 files (read in June and September)
    // outranked the 20260902 sidecar, so 2026 published old-method values and no route lines.
    if (!!a.v2 !== !!b.v2) return !!a.v2;
    // refDate only when both have one; otherwise both fall back to the period key
    const bothRef = a.v2 && b.v2;
    const ka = bothRef ? Number(a.v2!.refDate) : getPeriodKeySortValue(a.periodKey);
    const kb = bothRef ? Number(b.v2!.refDate) : getPeriodKeySortValue(b.periodKey);
    if (ka !== kb) return ka > kb;
    return (a.processedAt ?? '') >= (b.processedAt ?? '');
  };
  const dense = opts.everyScheduleChange;
  const isDense = (s: BuiltSnapshot) => !!dense && !!s.v2 && s.year >= dense.sinceYear;
  // CIV-5110: within a dense year the main reading is the sidecar period nearest the anchor date, so a winter rating
  // read in December never takes over the year from the fall one.
  const main = (a: BuiltSnapshot, b: BuiltSnapshot): boolean => {
    if (dense && isDense(a) && isDense(b)) {
      const da = anchorDistance(a.v2!.refDate, dense.anchorMmdd), db = anchorDistance(b.v2!.refDate, dense.anchorMmdd);
      if (da !== db) return da < db;
    }
    return later(a, b);
  };
  const winners = new Map<number, BuiltSnapshot>();
  const extras = new Map<number, BuiltSnapshot[]>();
  for (const s of valid) {
    if (limitedReadings.has(s)) { report.drops.push({ slug, route, label: s.label, reason: 'no weekday headline' }); continue; }
    const cur = winners.get(s.year);
    if (!cur) { winners.set(s.year, s); continue; }
    const [won, lost] = main(s, cur) ? [s, cur] : [cur, s];
    winners.set(s.year, won);
    if (isDense(won) && isDense(lost)) { (extras.get(s.year) ?? extras.set(s.year, []).get(s.year)!).push(lost); continue; }
    report.superseded++;
    if (disagree(cur.weekdayHeadwayMin, s.weekdayHeadwayMin)) report.yearDisagreements.push({ slug, route, year: s.year });
  }
  // CIV-5952: where a limited reading, not the winner, is the year's own reading, the winner carries it (applyLimitedReadings).
  for (const s of limitedReadings) {
    const won = winners.get(s.year);
    if (!won || !main(s, won.limitedReading ?? won)) continue;
    winners.set(s.year, { ...won, limitedReading: s, ...(isDense(s) && isDense(won) && s.v2!.refDate !== won.v2!.refDate ? { keepAsScheduleChange: true as const } : {}) });
  }
  const changes = [...extras.values()].flat()
    // one reading per refDate: two period files read on the same day are the same schedule
    .filter((s, i, all) => s.v2!.refDate !== winners.get(s.year)!.v2?.refDate && all.findIndex(o => o.v2!.refDate === s.v2!.refDate) === i)
    .map(s => ({ ...s, scheduleChange: true as const }));
  return [...winners.values(), ...changes].sort((a, b) => rank(a) - rank(b) || a.year - b.year);
}

/**
 * CIV-5952: swaps in the limited reading of each published year whose number came from another period, and lists it in
 * report.limitedYears. Runs after the publish rules (change-only, single-point, flat), so it never adds a year or a route:
 * it only stops another month's number standing in for a limited year. `displaced` holds the numbers to keep as dated
 * schedule changes.
 */
export function applyLimitedReadings<T extends { year: number; limitedReading?: BuiltSnapshot; keepAsScheduleChange?: true }>(
  slug: string, route: string, snapshots: T[], report: BuildReport,
): { snapshots: T[]; displaced: T[] } {
  const displaced: T[] = [];
  const out = snapshots.map(s => {
    const { limitedReading, keepAsScheduleChange, ...own } = s;
    if (!limitedReading) return s;
    report.limitedYears.push({ slug, route, year: s.year, refDate: limitedReading.v2!.refDate });
    if (keepAsScheduleChange) displaced.push(own as T);
    const { periodKey: _pk, processedAt: _pa, ...limited } = limitedReading;
    return limited as unknown as T;
  });
  return { snapshots: out, displaced };
}

/**
 * v2 publish filter. Legacy history is change-only: a snapshot is dropped when its weekday value
 * equals the previous one. Under v2 a snapshot that came from a sidecar (it carries `v2`) is a
 * documented "this route ran in this year" fact and is never dropped, so routesForYear lists every
 * route in every year it ran. Snapshots from the old per-route change files (no `v2`) only record
 * changes, so for them an unchanged year is unknown and the legacy rule still applies: nothing is
 * invented for a period that has no sidecar.
 */
export function filterSnapshotsForPublish<T extends { weekdayHeadwayMin: number | null; v2?: unknown }>(
  snapshots: T[],
  opts: { materializeAllPeriods: boolean; keepEveryV2Year: boolean },
): T[] {
  if (opts.materializeAllPeriods) return [...snapshots];
  return snapshots.filter((s, i) =>
    (opts.keepEveryV2Year && s.v2 !== undefined) || i === 0 || s.weekdayHeadwayMin !== snapshots[i - 1].weekdayHeadwayMin);
}

/**
 * A route whose first and last value are equal is normally left out (nothing changed). A v2 route
 * with any sidecar-backed snapshot ran in those years, so it stays: a flat route is still on the
 * map in the year being viewed.
 */
export function isFlatRouteToSkip(
  snapshots: Array<{ weekdayHeadwayMin: number | null; v2?: unknown }>,
  opts: { materializeAllPeriods: boolean; hasTripDuration: boolean; keepEveryV2Year: boolean },
): boolean {
  if (opts.materializeAllPeriods || opts.hasTripDuration) return false;
  if (opts.keepEveryV2Year && snapshots.some(s => s.v2 !== undefined)) return false;
  return snapshots[0].weekdayHeadwayMin === snapshots[snapshots.length - 1].weekdayHeadwayMin;
}

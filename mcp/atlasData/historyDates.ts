import { PERIOD_KEYS, PERIOD_LABELS, type PeriodKey } from '../../shared/config';
import { headwayEvery } from '../../shared/headwayText';
import { waysCompare, type HistoryReadingWay } from '../../shared/historyV2Reader';

/** CIV-4791: route_history's two-date comparison: which schedule Atlas has for each date asked, and the change per part of the day. */

export type AskedDate = { kind: 'now' } | { kind: 'year'; year: number } | { kind: 'month'; year: number; month: number } | { kind: 'day'; ymd: string };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const validDay = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };

/** A date or year the caller named: 2019, "2019", "fall 2019", "2019-10", "Oct 2019", "2019-10-21", or "now"/nothing. Null when unreadable. */
export function parseAskedDate(raw: unknown): AskedDate | null {
  if (raw == null || String(raw).trim() === '') return { kind: 'now' };
  const s = String(raw).trim().toLowerCase();
  if (['now', 'today', 'current', 'present', 'latest'].includes(s)) return { kind: 'now' };
  let m = s.match(/^(?:(?:fall|autumn)\s+)?(\d{4})$/);
  if (m) return { kind: 'year', year: Number(m[1]) };
  m = s.match(/^(\d{4})-(\d{2})$/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return { kind: 'month', year: Number(m[1]), month: Number(m[2]) };
  m = s.match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) return { kind: 'month', year: Number(m[2]), month: MONTHS.indexOf(m[1]) + 1 };
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m && validDay(Number(m[1]), Number(m[2]), Number(m[3]))) return { kind: 'day', ymd: s };
  return null;
}

export const askedText = (a: AskedDate): string => a.kind === 'now' ? 'now' : a.kind === 'year' ? String(a.year) : a.kind === 'month' ? `${a.year}-${pad(a.month)}` : a.ymd;

/** One schedule a side can land on: History's snapshots and, where shown, today's schedule. */
export interface DatedSchedule {
  label: string;
  /** YYYY-MM-DD where History kept the exact day, else null (the label's month only). */
  date: string | null;
  year: number;
  month: number | null;
  today: boolean;
  /** v1: an older schedule saved only when the route's frequency changed (no v2 sidecar), so years between two of them carry the earlier figure. */
  v1: boolean;
  /** How the figure was read (CIV-6036): two schedules compare, and a carried year stands between them, only when read the same way. */
  readingWay: HistoryReadingWay;
  /** minutes: the slowest regular wait (the figure the map's grade reads); trunk: the shared main stretch, only where stored and better. carriedFrom: the schedule a carried figure comes from. */
  cells: Partial<Record<PeriodKey, { text: string; minutes: number | null; trunk?: number | null; carriedFrom?: string; none: boolean; doubtful: boolean }>>;
}

const dayMs = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const msOf = (s: DatedSchedule) => s.date ? dayMs(s.date) : Date.UTC(s.year, (s.month ?? 7) - 1, 15, 12);
const targetMs = (a: Exclude<AskedDate, { kind: 'now' }>) => a.kind === 'day' ? dayMs(a.ymd) : a.kind === 'month' ? Date.UTC(a.year, a.month - 1, 15, 12) : Date.UTC(a.year, 9, 1, 12);

export interface PickedSide {
  asked: string;
  schedule: string;
  scheduleDate: string;
  match: 'exact date' | 'in the month asked' | 'in the year asked' | 'nearest Atlas has' | 'carried from earlier schedules';
  says: string;
  partial?: string;
  s: DatedSchedule;
}

/**
 * A year with no schedule kept, between two older-format (v1) schedules: History's own rule (#1591) is that the route ran as
 * it did, since older data saved a schedule only when frequency changed. Each part of the day reads as in the latest earlier
 * schedule that has it, named. Null when the year has a schedule, or either neighbour is not v1.
 */
function carriedYear(year: number, all: DatedSchedule[]): DatedSchedule | null {
  const kept = all.filter(x => !x.today);
  if (!kept.length || kept.some(x => x.year === year)) return null;
  const before = kept.filter(x => x.year < year), after = kept.filter(x => x.year > year);
  if (!before.length || !after.length) return null;
  const last = (xs: DatedSchedule[]) => [...xs].sort((a, b) => msOf(b) - msOf(a))[0];
  const latestBefore = last(before), earliestAfter = [...after].sort((a, b) => msOf(a) - msOf(b))[0];
  if (!latestBefore.v1 || !earliestAfter.v1) return null;
  // Both neighbours must have been read the same way (CIV-6036): across a single-to-re-read boundary the carried
  // figures would read as the grade though the two schedules are never compared, and each part of the day below
  // only carries from schedules read that same way as the latest earlier one.
  if (latestBefore.readingWay !== earliestAfter.readingWay) return null;
  const sameWayBefore = before.filter(x => x.readingWay === latestBefore.readingWay);
  const cells: DatedSchedule['cells'] = {};
  for (const k of PERIOD_KEYS) {
    const src = [...sameWayBefore].sort((a, b) => msOf(b) - msOf(a)).find(x => x.cells[k]);
    if (src) cells[k] = { ...src.cells[k]!, carriedFrom: src.label };
  }
  return { label: `${year} (no schedule kept)`, date: null, year, month: null, today: false, v1: true, readingWay: latestBefore.readingWay, cells };
}

function carriedSide(asked: Exclude<AskedDate, { kind: 'now' }>, s: DatedSchedule, keysHeld: PeriodKey[]): PickedSide {
  const from = keysHeld.filter(k => s.cells[k]?.carriedFrom).map(k => `${PERIOD_LABELS[k]} ${s.cells[k]!.carriedFrom}`).join(', ');
  return { asked: askedText(asked), schedule: s.label, scheduleDate: `none kept for ${s.year}`, match: 'carried from earlier schedules', s,
    says: `${askedText(asked)}: Atlas has no schedule kept for ${s.year}: older History saved a schedule only when the route's frequency changed, so the route ran as in the latest earlier schedule for each part of the day (${from}).` };
}

/**
 * The schedule nearest the date asked: "now" is today's schedule where History ends with it, else History's newest, which
 * `noCurrent` (CIV-7489) names as the last one Atlas has where the route has no current schedule.
 */
export function pickSchedule(asked: AskedDate, all: DatedSchedule[], todayIso: string, keysHeld: PeriodKey[], noCurrent?: string): PickedSide | null {
  if (!all.length) return null;
  let s: DatedSchedule, match: PickedSide['match'];
  if (asked.kind === 'now') {
    s = all.find(x => x.today) ?? [...all].sort((a, b) => msOf(b) - msOf(a))[0];
    match = noCurrent ? 'nearest Atlas has' : 'exact date';
  } else {
    const t = targetMs(asked);
    const askedYear = asked.kind === 'day' ? Number(asked.ymd.slice(0, 4)) : asked.year;
    const carried = carriedYear(askedYear, all);
    if (carried) return carriedSide(asked, carried, keysHeld);
    const inAsked = all.filter(x => x.year === askedYear && (asked.kind !== 'month' || x.month === asked.month));
    const pool = asked.kind === 'day' || !inAsked.length ? all : inAsked;
    s = [...pool].sort((a, b) => Math.abs(msOf(a) - t) - Math.abs(msOf(b) - t) || msOf(b) - msOf(a))[0];
    match = asked.kind === 'day' ? (s.date === asked.ymd ? 'exact date' : 'nearest Atlas has') : inAsked.includes(s) ? (asked.kind === 'month' ? 'in the month asked' : 'in the year asked') : 'nearest Atlas has';
  }
  const scheduleDate = s.today ? todayIso : s.date ?? `${s.year}-${pad(s.month ?? 1)} (Atlas holds the month only, not the day)`;
  const missing = keysHeld.filter(k => !s.cells[k]);
  const label = s.today ? "today's schedule" : `the ${s.label} schedule`;
  const says = asked.kind === 'now' ? noCurrent ?? `Now: ${label}, ${scheduleDate}.`
    : match === 'exact date' ? `${askedText(asked)}: ${label}, ${scheduleDate}, the exact date asked.`
    : match === 'nearest Atlas has' ? `${askedText(asked)}: Atlas has no schedule for exactly that; the nearest is ${label}, ${scheduleDate}.`
    : `${askedText(asked)}: ${label}, ${scheduleDate}, the schedule Atlas has ${match === 'in the year asked' ? 'in that year' : 'in that month'} (not a date you named).`;
  return { asked: askedText(asked), schedule: s.label, scheduleDate, match, says, ...(missing.length ? { partial: `This schedule has no figure for ${missing.map(k => PERIOD_LABELS[k]).join(', ')}: History holds only part of it.` } : {}), s };
}

/** The plain label for a change, as schedule_changes' "better" reads it: a shorter wait is more often. */
export function changeOf(a: DatedSchedule['cells'][PeriodKey], b: DatedSchedule['cells'][PeriodKey], vehicles = 'vehicles') {
  if (!a || !b) return { changeMinutes: null, direction: 'no comparison' as const, change: 'One schedule has no figure for this part of the day.' };
  if (a.none && b.none) return { changeMinutes: null, direction: 'same' as const, change: 'No service in either schedule.' };
  if (a.none) return { changeMinutes: null, direction: 'service added' as const, change: 'No service in the first schedule; service in the second.' };
  if (b.none) return { changeMinutes: null, direction: 'service ended' as const, change: 'Service in the first schedule; none in the second.' };
  if (a.minutes == null || b.minutes == null || a.doubtful || b.doubtful) return { changeMinutes: null, direction: 'no comparison' as const, change: 'A figure here is marked doubtful: no change is worked out.' };
  const d = b.minutes - a.minutes;
  const direction = d < 0 ? 'more often' as const : d > 0 ? 'less often' as const : 'same' as const;
  return { changeMinutes: d, direction, change: d === 0 ? 'Same wait.' : `${direction}: ${Math.abs(d)} min ${d < 0 ? 'shorter' : 'longer'} between ${vehicles}.` };
}

/**
 * CIV-4791: History stores the slowest regular wait in every schedule (the figure the change compares, the same measure on
 * both sides) and, only where a route has a faster shared main stretch, that stretch's wait too (the first number of a range).
 * Where only one side stores a main stretch, the slowest wait may have moved because a branch was read apart, not because
 * service changed (TTC 29: every 8 in 2019 and 2025, every 8–16 in 2024 and 2026): said plainly, with both stretch figures.
 */
export function mainStretchOf(a: DatedSchedule['cells'][PeriodKey], b: DatedSchedule['cells'][PeriodKey]) {
  const ta = a?.trunk ?? null, tb = b?.trunk ?? null;
  if (!a || !b || a.none || b.none || (ta == null) === (tb == null)) return ta != null && tb != null ? { mainStretchMinutes: { from: ta, to: tb } } : {};
  return {
    mainStretchMinutes: { from: ta ?? a.minutes, to: tb ?? b.minutes },
    // GitHub #1514 (CIV-4849): the slower wait named here is the stretch side's own (Brampton 1: every 20), never a fixed example.
    measuresDiffer: `Only the ${ta != null ? 'first' : 'second'} schedule stores a shared main stretch (the first number of its range); the other stores one number for the whole route. The slowest waits are not comparable, since the schedule with one number may not have read a branch apart (it may have run ${headwayEvery(ta != null ? a.minutes : b.minutes)} too), so no change in them is given. Say the main stretch reads ${ta ?? a.minutes} min in the first and ${tb ?? b.minutes} min in the second (the single number taken as the whole route's).`,
  };
}

/**
 * Where only one side stores a main stretch the slowest waits are not comparable (the older schedule may not have read a branch
 * apart: it may have run every 16 too), so no change in them is claimed: the change is the main stretch's, with both raw figures kept.
 */
export function comparableChange(a: DatedSchedule['cells'][PeriodKey], b: DatedSchedule['cells'][PeriodKey], vehicles = 'vehicles') {
  const base = changeOf(a, b, vehicles), stretch = mainStretchOf(a, b);
  if (!('measuresDiffer' in stretch) || !stretch.mainStretchMinutes) return { ...base, ...stretch };
  const fa = stretch.mainStretchMinutes.from as number, fb = stretch.mainStretchMinutes.to as number;
  const mainChange = fa === fb ? `main stretch ${headwayEvery(fa)} in both` : `main stretch ${headwayEvery(fa)}, then ${headwayEvery(fb)} (${fb < fa ? 'more often' : 'less often'}, ${Math.abs(fb - fa)} min ${fb < fa ? 'shorter' : 'longer'})`;
  // GitHub #1514 (CIV-4849): say which measure each figure above is, so "every 18 → every 20" beside "main stretch every 18
  // in both" reads as two different measures, not a change (Brampton 1 Evening, Oct 2017 against Dec 2026).
  const measureOf = (c: typeof a, trunk: number | null) => trunk != null ? `${headwayEvery(c!.minutes)} is that schedule's slowest part of the route` : `${headwayEvery(c!.minutes)} is one number for the whole route`;
  const slowest = `In the first, ${measureOf(a, a?.trunk ?? null)}; in the second, ${measureOf(b, b?.trunk ?? null)}.`;
  return { changeMinutes: null, direction: 'not comparable' as const, change: `Not comparable: ${mainChange}. ${slowest} The slowest waits above are not comparable (only one schedule reads a main stretch apart from its branches).`, ...stretch };
}

/** The change given for two waits read in different ways: none, as History shows none (STM 64 AM peak: 30, then one direction's own 8). */
const READ_DIFFERENTLY = { changeMinutes: null, direction: 'not comparable' as const, change: "Atlas can't compare these two schedules: it read them in different ways, or they may cover different directions. A difference between them may not be a change in service." };

/**
 * CIV-6126: whether two sides' waits in a part of the day may be compared: by History's own rule (waysCompare, CIV-6036), or
 * because both are the one schedule's figure (the same schedule asked twice, or a carried year beside the schedule it carries).
 */
function sidesCompare(a: DatedSchedule, b: DatedSchedule, k: PeriodKey): boolean {
  const source = (s: DatedSchedule) => s.cells[k]?.carriedFrom ?? s.label;
  return a === b || waysCompare(a.readingWay, b.readingWay) || (!a.today && !b.today && a.readingWay === b.readingWay && source(a) === source(b));
}

/** CIV-5269 (Atlas-Internal#1628): `vehicles` is the route's own word from the shared mode list (vehiclesWordForLabels): a streetcar's change is "between streetcars". */
export function compareHistorySides(from: PickedSide, to: PickedSide, vehicles = 'vehicles') {
  // Two waits only: "no service" on a side, a missing figure and a doubtful one keep their own words.
  const hasWait = (s: DatedSchedule, k: PeriodKey) => s.cells[k]?.minutes != null && !s.cells[k]!.doubtful;
  const rows = PERIOD_KEYS.filter(k => from.s.cells[k] || to.s.cells[k]).map(k => ({
    partOfDay: PERIOD_LABELS[k],
    from: from.s.cells[k]?.text ?? null, to: to.s.cells[k]?.text ?? null,
    ...(hasWait(from.s, k) && hasWait(to.s, k) && !sidesCompare(from.s, to.s, k) ? READ_DIFFERENTLY : comparableChange(from.s.cells[k], to.s.cells[k], vehicles)),
    ...(from.s.cells[k]?.carriedFrom ? { fromCarriedFrom: from.s.cells[k]!.carriedFrom } : {}),
    ...(to.s.cells[k]?.carriedFrom ? { toCarriedFrom: to.s.cells[k]!.carriedFrom } : {}),
  }));
  const side = (p: PickedSide) => ({ asked: p.asked, schedule: p.schedule, scheduleDate: p.scheduleDate, match: p.match, says: p.says, ...(p.partial ? { partial: p.partial } : {}) });
  return { from: side(from), to: side(to), byPartOfDay: rows };
}

/**
 * CIV-6126: the saved schedules route_history may offer to set against today: each one that asking for its year picks, and
 * whose comparison with today gives a change in at least one part of the day. It asks the comparison itself, so the answer
 * never offers a year the next call would refuse. None where the answer has no row for today.
 */
export function comparableWithToday(all: DatedSchedule[], todayIso: string, keysHeld: PeriodKey[]): string[] {
  if (!all.some(s => s.today)) return [];
  const now = pickSchedule({ kind: 'now' }, all, todayIso, keysHeld)!;
  return all.filter(s => !s.today).filter(s => {
    const from = pickSchedule({ kind: 'year', year: s.year }, all, todayIso, keysHeld);
    return from?.s === s && compareHistorySides(from, now).byPartOfDay.some(r => r.changeMinutes != null);
  }).map(s => s.label);
}

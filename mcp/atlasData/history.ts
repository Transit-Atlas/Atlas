import type { McpAgency } from '../../shared/mcpStore';
import { agencyTodayIso } from '../nowClock';
import { givesNoEndDate } from '../../shared/feedAvailability';
import { PERIOD_KEYS, PERIOD_LABELS, type PeriodKey } from '../../shared/config';
import { type DayType } from '../../shared/rules/days';
import { compareRouteNumber } from '../../shared/sortCompare';
import { snapshotsNewestFirst, usableSnapshots } from '../../shared/snapshotOrder';
import { historyDayPeriodValue, historyDayTrunk } from '../../shared/historyYearMap';
import { buildHistoryNetwork, passesHistoryLimit, valueOf as networkValue } from '../historyNetwork';
import type { HistoryNetwork } from '../../shared/historyNetwork';
import { snapshotReadOlderWay, snapshotReadingWay } from '../../shared/historyV2Reader';
import { withScheduleChanges } from '../../shared/historyScheduleChanges';
import { headwayEvery } from '../../shared/headwayText';
import { LIMITED_SERVICE_LABEL } from '../../shared/noticeCopy';
import { frequencyShown, frequencyWithLowText } from '../../shared/frequencyDisplay';
import { findRoute } from './routes';
import { findRouteOn } from './routeThatDay';
import { noCurrentScheduleFor } from './noCurrentSchedule';
import { vehiclesWordForLabels } from '../../shared/modeVehicles';
import { store } from './state';
import type { PeriodFigure } from '../../shared/mcpStore';
import { publicTierOf } from '../../shared/rules/frequency';
import { isoDate } from '../../shared/dateText';
import { periodForAnswer } from './figures';
import { comparableWithToday, compareHistorySides, parseAskedDate, pickSchedule, type DatedSchedule } from './historyDates';
import { MCP_ANSWER_NOTES } from '../answerNotes';

type CatalogAgency = McpAgency;

/**
 * "Now" for History's doubtful rule, by part of the day: today's schedule where the answer shows it as the last row (#1619:
 * Kingston 501's newest History snapshot runs every 15 midday, today's schedule every 30), else History's newest snapshot.
 * Where now has no figure in that part of the day, its best figure.
 */
export function historyNow(todayWait: Partial<Record<PeriodKey, number>> | null, newestValue: (k: PeriodKey) => number | null): (k: PeriodKey) => number | null {
  const own = (k: PeriodKey) => (todayWait ? todayWait[k] : newestValue(k)) ?? null;
  const best = Math.min(...PERIOD_KEYS.map(own).filter((v): v is number => v != null));
  return k => own(k) ?? (Number.isFinite(best) ? best : null);
}
/** Doubtful: every 3 minutes or less in an old schedule, on a route that now runs every 30 minutes or more (GitHub #1580). */
export const isDoubtfulHistoryFigure = (old: number | null, now: number | null) => old != null && old <= 3 && now != null && now >= 30;

/** CIV-3206: an agency's History network file: the store's own (the hosted split release), else built from its History routes. */
export async function historyNetwork(slug: string): Promise<HistoryNetwork | null> {
  if (store.historyNetwork) return store.historyNetwork(slug);
  const names = await store.historyIndex(slug);
  if (!names) return null;
  const routes = (await Promise.all(names.map((_, i) => store.historyRoute(slug, i)))).filter((r): r is NonNullable<typeof r> => !!r);
  return buildHistoryNetwork({ slug, routes });
}

/**
 * CIV-3206: each History year, the routes that run every `minutes` or better in a part of the day on a day type, by
 * History's own frequency limit (passesHistoryLimit, as its year view filters). A figure the doubtful rule marks
 * (#1580: 3 min or less on a route that now runs every 30 or more) is not counted, and is listed.
 */
/** Whether History has any route for the agency (its route list), for when the network file isn't there. */
export async function hasHistory(slug: string): Promise<boolean> { return !!(await store.historyIndex(slug))?.length; }

/**
 * CIV-5382 (#1655): the years History has for each of `slugs` that it has at all (network_history's yearsWithHistory), from
 * the store's one list where it has it, else each agency's network.
 */
export async function historyYearsOf(slugs: readonly string[]): Promise<Map<string, number[]>> {
  const all = store.historyYears ? await store.historyYears() : null;
  const out = new Map<string, number[]>();
  for (const slug of slugs) {
    const years = all ? all[slug] : (await hasHistory(slug)) ? (await historyNetwork(slug))?.years : undefined;
    if (years?.length) out.set(slug, years);
  }
  return out;
}

export function networkYears(net: HistoryNetwork, day: DayType, key: PeriodKey, minutes: number) {
  const k = PERIOD_KEYS.indexOf(key);
  const name = (i: number) => net.routes[i][0];
  // Each route's newest figure in this part of the day: its cell in the latest year it appears with one.
  const newest = new Map<number, number | null>();
  for (const year of [...net.years].reverse()) for (const [i, , days] of net.byYear[year] ?? []) if (!newest.has(i)) { const c = days[day]?.[k]; newest.set(i, typeof c === 'number' ? c : null); }
  const years = net.years.map(year => {
    const rows = (net.byYear[year] ?? []).filter(r => r[2][day]);
    // A year whose schedules store no figure by part of the day on this day (only "no trips" or limited rows): History shows none.
    if (!rows.some(r => r[2][day]!.some(c => typeof c === 'number'))) return { year, figures: `none for ${day}` };
    const cell = (r: typeof rows[number]) => r[2][day]![k];
    const passing = rows.filter(r => passesHistoryLimit(networkValue(cell(r)), minutes, key));
    const doubtful = passing.filter(r => { const c = cell(r); return isDoubtfulHistoryFigure(typeof c === 'number' ? c : null, newest.get(r[0]) ?? null); });
    const meeting = passing.filter(r => !doubtful.includes(r));
    const carried = meeting.filter(r => r[1] != null);
    return {
      year, routesMeeting: meeting.length, routesWithFrequency: rows.filter(r => typeof cell(r) === 'number').length,
      routes: meeting.map(r => name(r[0])).sort(compareRouteNumber),
      ...(carried.length ? { carriedFromOlderSchedule: carried.map(r => `${name(r[0])} (${r[1]})`) } : {}),
      ...(doubtful.length ? { notCountedDoubtful: doubtful.map(r => `${name(r[0])}: ${headwayEvery(cell(r) as number)}`) } : {}),
    };
  });
  // Round 4 H9: an assistant diffed two years' route lists by hand and listed a route already meeting the bar as new.
  // Each year with figures names the routes that meet the bar now but didn't in the year before it, and the reverse,
  // apart from routes with no figure in this part of the day in one of the two years. CIV-7215 (#2264): "no service" is
  // said only where History recorded no trips ('none'); a blank or limited cell, or no schedule that year, is no figure.
  const readingIn = (year: number) => {
    const out = new Map<string, 'figure' | 'none' | 'unknown'>();
    for (const r of net.byYear[year] ?? []) {
      const c = r[2][day]?.[k], n = name(r[0]), read = typeof c === 'number' ? 'figure' : c === 'none' ? 'none' : 'unknown', had = out.get(n);
      // Two routes with one name: a figure on either counts, and "no service" needs both.
      out.set(n, !had || had === read ? read : had === 'figure' || read === 'figure' ? 'figure' : 'unknown');
    }
    return (route: string) => out.get(route) ?? 'unknown';
  };
  let before: { routes: string[]; reading: ReturnType<typeof readingIn> } | null = null;
  return years.map(y => {
    if (!('routes' in y)) return y;
    const prev = before, reading = readingIn(y.year);
    before = { routes: y.routes, reading };
    if (!prev) return y;
    const gained = y.routes.filter(r => !prev.routes.includes(r)), lost = prev.routes.filter(r => !y.routes.includes(r));
    const gainedFrom = (was: string) => gained.filter(r => prev.reading(r) === was), lostTo = (now: string) => lost.filter(r => reading(r) === now);
    const list = (field: string, routes: string[]) => (routes.length ? { [field]: routes } : {});
    return { ...y, sincePreviousYear: {
      nowMeeting: gainedFrom('figure'), noLongerMeeting: lostTo('figure'),
      ...list('meetingButNoServiceYearBefore', gainedFrom('none')),
      ...list('meetingButNoFigureYearBefore', gainedFrom('unknown')),
      ...list('metYearBeforeButNoServiceThisYear', lostTo('none')),
      ...list('metYearBeforeButNoFigureThisYear', lostTo('unknown')),
    } };
  });
}

/**
 * #1956: which History route a question names, by the rule route_frequency uses (findRoute), so the two tools pick the
 * same route. A route number never lands on another number that only contains it (Halifax "1" read as 21); -1 for none.
 */
export function historyRouteIndex(names: Array<[string, string | null]>, query: string): number {
  const rows = names.map(([short, name], i) => ({ shortName: short, name: short, longName: name, mode: '', i }));
  const hit = findRoute(rows, query);
  if (!hit) return -1;
  const q = query.trim();
  const lead = (x: string) => (x.match(/^0*(\d+)/)?.[1] ?? null);
  if (/^\d+$/.test(q) && lead(hit.shortName) !== lead(q)) return -1;
  return hit.i;
}

/** A route's History: each schedule Atlas has kept, oldest first, with its value in each period, read as History reads it. */
/**
 * Today's row in route_history, one part of the day: the wait, and, #2331 (CIV-4554), the tier the map's filter keeps the
 * route at where that is slower than the wait's own tier (Kingston 12 PM peak: every 30, kept at ≤60), so the figure and
 * the map's filter don't read as a contradiction.
 */
export function todayHistoryCell(f: PeriodFigure): string | null {
  const wait = todayHistoryMinutes(f);
  if (wait == null) return f.shown === 'no service' ? 'no service' : null;
  const keptAt = periodForAnswer(f).filter?.keptAt ?? null;
  const ownTier = publicTierOf(wait);
  return keptAt != null && (ownTier == null || keptAt > ownTier)
    ? `${frequencyWithLowText(wait, todayTrunk(f))} (the map's frequency filter keeps it at ≤${keptAt} min)`
    : frequencyWithLowText(wait, todayTrunk(f));
}

/**
 * CIV-5269 (Atlas-Internal#1628): today's figure read as History reads its own schedules: the slow end of the range the route
 * list shows ("every 8–16 min": 16, the slowest regular wait), else the wait. TTC 29's today row read "every 8" (its shared
 * stretch's typical wait) beside History's Nov 2026 "every 8–16", and models read it as a change.
 */
export function todayHistoryMinutes(f: PeriodFigure): number | null {
  if (f.waitMinutes == null) return null;
  const m = /^every (\d+)–(\d+) min/.exec(f.shown);
  return m ? Math.max(Number(m[2]), f.waitMinutes) : f.waitMinutes;
}

/**
 * CIV-5170 (Atlas-Internal#1601): a schedule's main stretch counts only where its row shows it (the low end of its range, by the
 * one range rule), so a comparison never cites one the row doesn't give (TTC 504 Oct 2015 PM peak: stored 4, shown "every 5 min").
 */
export const shownMainStretch = (t: number | null | undefined, min: number): number | null => (t != null && t < min && frequencyShown(t, min)?.top != null ? t : null);

/**
 * CIV-5170 (Atlas-Internal#1601): today's main stretch, as History's own schedules store it: the low end of the range the route
 * list shows ("every 5–10 min": 5), where it is faster than the wait; null for one number. So a comparison with today reads the
 * same measure on both sides (TTC 504 midday: History's Oct 2015 every 4 against today's main stretch every 5, not its every 10).
 */
export function todayTrunk(f: PeriodFigure): number | null {
  const m = /^every (\d+)–(\d+) min/.exec(f.shown);
  const low = m ? Number(m[1]) : null;
  const wait = todayHistoryMinutes(f);
  return low != null && wait != null ? shownMainStretch(low, wait) : null;
}

export async function routeHistory(agency: CatalogAgency, routeQuery: string, day: DayType, dates: { from_date?: unknown; to_date?: unknown } = {}) {
  const slug = agency.slug;
  const agencyToday = agencyTodayIso(agency.slug, agency.timezone);
  // CIV-4791: the dates asked, read first so an unreadable one is told before any lookup.
  const asks = (['from_date', 'to_date'] as const).map(key => {
    const a = parseAskedDate(dates[key]);
    if (!a) throw new Error(`Give ${key} as a year (2019), a month (2019-09), a date (2019-10-21) or "now".`);
    return a;
  });
  const compare = dates.from_date != null || dates.to_date != null;
  const names = await store.historyIndex(slug);
  if (!names) return null;
  const at = historyRouteIndex(names, routeQuery);
  const route = at >= 0 ? await store.historyRoute(slug, at) : null;
  if (!route) return { route: null, routes: names.length };
  const snaps = [...snapshotsNewestFirst(usableSnapshots(withScheduleChanges(route)))].reverse();
  const newest = snaps[snaps.length - 1];
  const valueOf = (s: typeof snaps[number] | undefined, k: PeriodKey) => { if (!s) return null; const v = historyDayPeriodValue(s as never, day, k); return v.kind === 'value' ? v.min : null; };
  // CIV-3752: a schedule's figure in the History app's own words (History.tsx snapshotHeadwayLabel): "every 15–52 min" where
  // the shared stretch runs more often than the period's value and the one range rule shows it, else the value alone.
  const historyText = (s: typeof snaps[number], k: PeriodKey, min: number) => {
    return frequencyWithLowText(min, trunkOf(s, k));
  };
  const trunkOf = (s: typeof snaps[number], k: PeriodKey) => {
    const snap = s as unknown as { trunkHeadwayByPeriod?: Partial<Record<PeriodKey, number | null>> };
    return day === 'Saturday' || day === 'Sunday' ? historyDayTrunk(s as never, day, k) : snap.trunkHeadwayByPeriod?.[k] ?? undefined;
  };
  // GitHub #1580: some old schedules hold impossible values (1-3 min on routes that now run every 30 or more), most
  // likely two copies of a service counted together. Until that is fixed, such a value is marked, not reported as real.
  // "Now" is the newest schedule's figure in the same part of the day, or, where it has none there, its best figure.
  // CIV-1840: History can end before the schedule on the map (Kingston 12's last snapshot is Aug 2026, midday only, while
  // today's schedule runs every 30 from 6:30 AM). When the agency was refreshed after History's newest snapshot, end with
  // today's schedule as a row, from the same figures route_frequency gives.
  const monthOf = (label: string) => { const t = Date.parse(`1 ${label} UTC`); return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 7); };
  const newestMonth = newest ? monthOf(newest.label) : null;
  const refreshed = agency.lastRefreshedAt?.slice(0, 7) ?? null;
  let current: Record<string, string> | null = null;
  let todayFigures: DatedSchedule['cells'] = {};
  // Today's schedule, where it is shown as the last row: then "now" for the doubtful rule is today, not History's newest (#1619).
  let todayWait: Partial<Record<PeriodKey, number>> | null = null;
  // GitHub #1515 (CIV-4851): a newest schedule saved before History v2 is read the older way (one direction's own wait), so
  // today's row, from the same figures route_frequency gives, is shown beside it even in the same month.
  const olderWay = (s: typeof snaps[number] | undefined) => !!s && snapshotReadOlderWay(s as unknown as { v2?: unknown; olderReading?: unknown });
  if (newestMonth && ((refreshed && refreshed > newestMonth) || olderWay(newest))) {
    try {
      const today = await findRouteOn(agency, route.routeShortName, day);
      if (today) {
        const cells = PERIOD_KEYS.flatMap(k => { const text = todayHistoryCell(today.figures[k]); return text ? [[PERIOD_LABELS[k], text]] : []; });
        const through = agency.lastFeedExpiry && !givesNoEndDate({ noFeedEnd: agency.noFeedEnd, end: agency.lastFeedExpiry }, agencyToday.replace(/-/g, '')) ? `, runs to ${agency.lastFeedExpiry.slice(0, 4)}-${agency.lastFeedExpiry.slice(4, 6)}-${agency.lastFeedExpiry.slice(6, 8)}` : '';
        todayFigures = Object.fromEntries(PERIOD_KEYS.flatMap(k => { const f = today.figures[k]; const text = todayHistoryCell(f); return text ? [[k, { text, minutes: todayHistoryMinutes(f), trunk: todayTrunk(f), none: f.waitMinutes == null, doubtful: false }]] : []; }));
        todayWait = Object.fromEntries(PERIOD_KEYS.flatMap(k => { const w = todayHistoryMinutes(today.figures[k]); return w != null ? [[k, w]] : []; }));
        current = { schedule: `Today's schedule on Atlas's map (History's newest is ${newest.label}${through})`, ...Object.fromEntries(cells) };
      }
    } catch { /* no route data here: History alone */ }
  }
  // CIV-7489: a route on no day of today's schedule says so, instead of its last schedule standing for now.
  const noCurrent = current || !newest ? null : await noCurrentScheduleFor(agency, { name: route.routeShortName, longName: route.routeName ?? null }, day, { label: newest.label, month: newestMonth }).catch(() => null);
  const nowOf = historyNow(todayWait, k => valueOf(newest, k));
  const suspect = (s: typeof snaps[number], k: PeriodKey) => (todayWait != null || s !== newest) && isDoubtfulHistoryFigure(valueOf(s, k), nowOf(k));
  // CIV-4791: the two schedules nearest the dates asked, each figure side by side with the change. Dates are the day History
  // read (v2 refDate) where kept; "now" is today's schedule where the answer shows it, else History's newest.
  const dated: DatedSchedule[] = snaps.map(sn => {
    const ref = (sn as unknown as { v2?: { refDate?: string } }).v2?.refDate;
    const m = monthOf(sn.label);
    const cells: DatedSchedule['cells'] = {};
    for (const k of PERIOD_KEYS) {
      const v = historyDayPeriodValue(sn as never, day, k);
      if (v.kind === 'value') { const bad = suspect(sn, k); cells[k] = { text: bad ? `${historyText(sn, k, v.min)} (doubtful: likely a data error, being checked)` : historyText(sn, k, v.min), minutes: v.min, trunk: shownMainStretch(trunkOf(sn, k), v.min), none: false, doubtful: bad }; }
      else if (v.kind === 'none') cells[k] = { text: 'no service', minutes: null, none: true, doubtful: false };
    }
    return { label: sn.label, date: ref && /^\d{8}$/.test(ref) ? isoDate(ref) : null, year: sn.year, month: m ? Number(m.slice(5, 7)) : null, today: false, v1: !(sn as unknown as { v2?: unknown }).v2, readingWay: snapshotReadingWay(sn as unknown as { v2?: unknown; olderReading?: unknown }), cells };
  });
  const todayIso = agencyToday;
  if (current) dated.push({ label: "Today's schedule", date: todayIso, year: Number(todayIso.slice(0, 4)), month: Number(todayIso.slice(5, 7)), today: true, v1: false, readingWay: 'current', cells: todayFigures });
  // The parts of the day History holds for this route in any schedule: a schedule lacking one of them is partial.
  const held = PERIOD_KEYS.filter(k => dated.some(d => d.cells[k] && !d.cells[k]!.none));
  let flagged = 0;
  // The saves holding one direction's own wait, not the map's grade: named in olderReading, and in the tool's figureNote.
  const oneDirection = snaps.filter(s => olderWay(s) && snapshotReadingWay(s as never) === 'single').map(s => s.label).join(', ');
  const out = {
    ...(oneDirection ? { oneDirection } : {}),
    route: route.routeShortName, name: route.routeName ?? null,
    ...(noCurrent ? { noCurrentSchedule: noCurrent.tell } : {}),
    // CIV-6126: ahead of the figures: after them, an assistant had already set 2019 against today (TTC 504).
    ...(snaps.some(olderWay) ? { olderReading: MCP_ANSWER_NOTES.historyOlderReading(snaps.filter(olderWay).map(s => s.label).join(', '), oneDirection, comparableWithToday(dated, todayIso, held).join(', ')) } : {}),
    schedules: [...snaps.map(s => ({ schedule: current && s === newest && olderWay(s) ? MCP_ANSWER_NOTES.historyOlderRow(s.label) : s.label, ...Object.fromEntries(PERIOD_KEYS.map(k => {
      const v = historyDayPeriodValue(s as never, day, k);
      if (v.kind === 'value' && suspect(s, k)) { flagged++; return [PERIOD_LABELS[k], `${historyText(s, k, v.min)} (doubtful: likely a data error, being checked)`]; }
      // CIV-5952: a limited reading says so with no figure, never left out as if unknown.
      return [PERIOD_LABELS[k], v.kind === 'value' ? historyText(s, k, v.min) : v.kind === 'none' ? 'no service' : v.kind === 'limited' ? LIMITED_SERVICE_LABEL : null];
    }).filter(([, v]) => v != null)) })), ...(current ? [current] : [])],
    ...(flagged ? { warning: `${flagged} figure(s) marked doubtful: every 3 minutes or less in an old schedule, on a route that now runs every 30 minutes or more. These are most likely data errors, not real service; don't report them as fact.` } : {}),
  };
  if (!compare) return out;
  const from = pickSchedule(asks[0], dated, todayIso, held, noCurrent?.says), to = pickSchedule(asks[1], dated, todayIso, held, noCurrent?.says);
  if (!from || !to) return out;
  const mode = await findRouteOn(agency, route.routeShortName, day).then(r => r?.mode ?? null).catch(() => null);
  return { ...out, comparison: compareHistorySides(from, to, vehiclesWordForLabels(mode ? [mode] : [])) };
}

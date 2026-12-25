/**
 * CIV-5966 (Ryan, 2026-12-15, picked 2: "2 and next"): where a route's figure for a part of the day reads Irregular only because
 * its service ends (or starts) partway through, the headline, the route list and Studio say what runs and when it stops, in the
 * card's own words ("every 30 min until 12:58 AM", "every 15 min from 6:38 AM"). The map's colour and filters still count the
 * wait to the end of the part of the day, so they don't change (0 grade changes).
 *
 * The one test every reader asks, read from the release's own fields as the study counted it
 * (Atlas-Internal studies/2026-12-15-civ-5966-service-ends-partway): each direction's main stretch value for the period
 * (stretchMeta.main.period), and its main-stretch edge (stretchPeriodEdge) where service ends (`until`, no `then`) or starts
 * (`from`, with no `before` or with its early buses named, CIV-6903) inside the period, whose `every` is the spacing while it runs.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { PeriodKey } from './config';
import { tierOfHeadway } from './colors';
import { copyPeriodEdge, edgeClockMinutes, type PeriodEdge } from './periodEdge';
import { earlyBusesNamed, periodEdgeText } from './periodEdgeWords';
import { allStretches, directionStretch } from './measuringStop';
import { MINUTES_PER_DAY, PERIOD_MINUTES } from './rules/periods';
import { periodFilterValue } from './periodEligibility';

/**
 * CIV-6502: a direction's reading for these tests. Its main stretch where the release has one; for a route with no stretch data
 * at all (Sudbury 4, Yakima 3: one row per direction), the row's own fields read the same way: its filter value (periodFilterValue,
 * as the pipeline stamps it), its own end or start (rowPeriodEdge, read like stretchPeriodEdge) and its first and last departure.
 */
type EdgeField = PeriodEdge & { partOfRoute?: boolean; stretch?: 'main' | number };
interface DirectionReading {
  value: (period: PeriodKey) => number | null | undefined;
  edge: (period: PeriodKey) => EdgeField | undefined;
  span: { first?: number | null; last?: number | null; est?: readonly number[] } | null | undefined;
  departuresByHour?: Record<string, number | null | undefined>;
  filter: (period: PeriodKey) => number | null | undefined;
}
function directionReading(p: ShapeProperties): DirectionReading | undefined {
  const main = directionStretch(p);
  if (main?.period) {
    return {
      value: k => main.period?.[k],
      edge: k => p.stretchPeriodEdge?.[k] as EdgeField | undefined,
      span: main.span,
      departuresByHour: main.departuresByHour as DirectionReading['departuresByHour'],
      filter: k => p.directionFilterHeadwayByPeriod?.[k],
    };
  }
  if (allStretches(p).length > 0) return undefined;
  const value = (k: PeriodKey) => periodFilterValue({
    headway: p.headwayByPeriod?.[k] ?? null,
    coverage: p.periodCoverageHeadway?.[k],
    sustained: p.headwayByPeriodSustained?.[k] === true,
  });
  return { value, edge: k => p.rowPeriodEdge?.[k], span: p.departureSpan, filter: value };
}

/** A direction's main-stretch edge for the period when it is a plain end or start, or a start whose words name the buses before it. */
type PartwayEdge = PeriodEdge & { partOfRoute?: true };
/** CIV-6523: an edge with the worked-out times (`est`) its own words name, and no others. */
function marked<E extends PeriodEdge>({ est: _, ...edge }: E, est: readonly number[] | undefined): E {
  const named = [...new Set(edgeClockMinutes(edge as E))].filter(m => est?.includes(m));
  return { ...edge, ...(named.length ? { est: named } : {}) } as E;
}
function partwayEdgeOf(p: ShapeProperties, period: PeriodKey, earlyBuses = false): PartwayEdge | undefined {
  const e = directionReading(p)?.edge(period);
  if (!e?.every || (e.stretch !== undefined && e.stretch !== 'main')) return undefined;
  // #1888: a time other trips run on past without serving the stop stays marked as part of the route's.
  const part = e.partOfRoute ? { partOfRoute: true as const } : {};
  if (e.until != null && e.then == null) return marked({ until: e.until, every: e.every, ...part }, e.est);
  if (e.from != null && e.before == null) return marked({ from: e.from, every: e.every, ...part }, e.est);
  // CIV-6903 (Ryan's CIV-5882 pick, "1 and next", lost to the lists in a branch split): a slow start whose words name its early buses
  // ("At 9:46 AM, then every 40 min from 11:21 AM"). One whose words give the slow part a number ("every 70 min, then every 35") isn't one.
  if (earlyBuses && e.from != null && earlyBusesNamed(e)) return marked({ from: e.from, every: e.every, before: e.before, ...(e.early ? { early: e.early } : {}), ...part }, e.est);
  return undefined;
}

/**
 * One row per direction: its main stretch row (the study's pick), else the first row carrying the main stretch. CIV-6502: a route
 * with no stretch data has no row standing for its direction, so each of its rows counts on its own and every test reads them all
 * (Yakima 3 weekday midday: two rows toward 5th Ave., each every 60 until 1:51 PM).
 */
function mainRowByDirection(features: readonly ShapeProperties[]): Map<string, ShapeProperties> {
  const byDirection = new Map<string, ShapeProperties>();
  // A route with stretch data anywhere reads only its stretches (Bangor 6113: a two-trip pattern without one stays out).
  const rowsOnly = !features.some(p => allStretches(p).length > 0);
  features.forEach((p, i) => {
    if (!directionReading(p)) return;
    if (!directionStretch(p)?.period) { if (rowsOnly) byDirection.set(`row ${i}`, p); return; }
    const dir = String(p.directionId ?? '0');
    if (!byDirection.has(dir) || p.stretchRole === 'main') byDirection.set(dir, p);
  });
  return byDirection;
}

/** A clock hour or minute after midnight on the service day's own scale (2 AM is 26:00, as the periods count it). */
const onServiceDay = (minute: number) => (minute < PERIOD_MINUTES.amPeak.start ? minute + MINUTES_PER_DAY : minute);

/** Whether a direction has any departure in the period, by its counted hours. */
const runsIn = (p: ShapeProperties, period: PeriodKey): boolean => Object.entries(directionReading(p)?.departuresByHour ?? {}).some(([hour, trips]) => {
  const start = onServiceDay(Number(hour) * 60);
  return !!trips && start >= PERIOD_MINUTES[period].start && start < PERIOD_MINUTES[period].end;
});

/**
 * CIV-6933: a direction's first departure on the period's scale. One before 6 AM starts the same day's service, so for every part of the day
 * but Overnight it is that morning, never the next (New York Bx1's 5:59 AM read as 29:59, so the direction counted as not running).
 */
const firstOn = (first: number, period: PeriodKey) => (period === 'overnight' ? onServiceDay(first) : first);

/** The minutes of the period a direction runs outside a route's stated time: after an end, or before a start. */
function minutesPast(p: ShapeProperties, period: PeriodKey, edge: PeriodEdge): number {
  const main = directionReading(p);
  const { start, end } = PERIOD_MINUTES[period];
  // CIV-6903: against a start after named early buses, a direction's own such start counts from its steady service, not its early buses.
  const own = partwayEdgeOf(p, period, edge.before != null);
  const first = own?.from ?? main?.span?.first, last = own?.until ?? main?.span?.last;
  let past = 0;
  for (const [hour, trips] of Object.entries(main?.departuresByHour ?? {})) {
    const hourStart = onServiceDay(Number(hour) * 60);
    if (!trips || hourStart < start || hourStart >= end) continue;
    const from = Math.max(hourStart, first != null ? firstOn(first, period) : hourStart, edge.until != null ? onServiceDay(edge.until) : hourStart);
    const to = Math.min(hourStart + 60, last != null ? onServiceDay(last) : Infinity, edge.from != null ? onServiceDay(edge.from) : Infinity);
    past += Math.max(0, to - from);
  }
  return past;
}

/**
 * A direction's last (or first) trip where it falls inside the period and the direction runs at `every` or better until (or from) then, though
 * not early (or late) enough to be marked as an edge: Halifax 1 weekday Late ends at 12:42 AM one way and 1:07 AM the other.
 */
const runsAt = (p: ShapeProperties, period: PeriodKey, every: number) => (directionReading(p)?.filter(period) ?? Infinity) <= every;
function lastInside(p: ShapeProperties, period: PeriodKey, every: number): number | undefined {
  const last = directionReading(p)?.span?.last;
  return last != null && onServiceDay(last) < PERIOD_MINUTES[period].end - every && runsAt(p, period, every) ? last : undefined;
}
function firstInside(p: ShapeProperties, period: PeriodKey, every: number): number | undefined {
  const first = directionReading(p)?.span?.first;
  return first != null && firstOn(first, period) > PERIOD_MINUTES[period].start + every && runsAt(p, period, every) ? first : undefined;
}

/**
 * #1887: a list's time is when the route stops or starts running, so it is the latest end (or earliest start) of its directions, and
 * there is none where another direction runs on past it for more than one more wait: straight through (New York 5 Saturday AM peak) or
 * starting as this one ends (New York 6 express weekday midday, to 12:47 PM one way and from 12:52 PM the other, read "until 12:47 PM").
 * An edge that slows down rather than ends ("until X, then every N"), or that says it is for part of the route, says nothing false and stays.
 */
export function routeWideEdge<E extends PeriodEdge & { partOfRoute?: boolean }>(features: readonly ShapeProperties[], period: TimePeriod, edge: E | undefined): E | undefined {
  if (!edge || period === 'all' || edge.partOfRoute || edge.then != null || edge.before != null || (edge.until == null) === (edge.from == null)) return edge;
  const k = period as PeriodKey;
  const rows = [...mainRowByDirection(features).values()];
  const route: E = { ...edge }, est = [...(edge.est ?? [])];
  for (const p of rows) {
    const own = partwayEdgeOf(p, k);
    // CIV-6523: the route's time may be this direction's first or last trip rather than an edge, marked on its span.
    est.push(...(own?.est ?? []), ...(directionReading(p)?.span?.est ?? []));
    const until = own?.until ?? lastInside(p, k, route.every), from = own?.from ?? firstInside(p, k, route.every);
    if (route.until != null && until != null && onServiceDay(until) > onServiceDay(route.until)) route.until = until;
    if (route.from != null && from != null && onServiceDay(from) < onServiceDay(route.from)) route.from = from;
  }
  return rows.some(p => minutesPast(p, k, route) > route.every) ? undefined : marked(route, est);
}

/** #1887: the whole route's edge for a card row's own words ("every 30 min until 5:53 PM"): the same with the route's time, or none in it. Undefined where no edge wrote the words. */
export function routeWideWordsEdge(features: readonly ShapeProperties[], period: TimePeriod, words: string | undefined): { edge?: PeriodEdge } | undefined {
  if (!words || period === 'all') return undefined;
  for (const p of features) {
    const edge = p.stretchPeriodEdge?.[period as PeriodKey];
    if (edge?.every && periodEdgeText(copyPeriodEdge(edge)) === words) return { edge: routeWideEdge(features, period, copyPeriodEdge(edge)) };
  }
  return undefined;
}

/** #1887: a card row's own words as the whole route's: the same, with the route's time, or none. */
export function routeWideWords(features: readonly ShapeProperties[], period: TimePeriod, words: string | undefined): string | undefined {
  const found = routeWideWordsEdge(features, period, words);
  return found ? found.edge && periodEdgeText(found.edge) : words;
}

/**
 * The route's words for the period where its figure is set only by service ending or starting partway:
 * an edge whose `every` is the route's slower direction while it runs. Undefined where no direction has such an edge, where the
 * figure while it runs is no faster than the route's figure, or where it is itself past the last tier (still Irregular: the
 * study's 992), or where a direction without an edge runs slower, in another tier. With directions ending at different times, the slower direction's edge, and among equals the
 * latest end (or earliest start): when the route stops (or starts) running. `earlyBuses` counts a start whose words name the buses before it
 * (CIV-6903), and answers only with one, in the card's exact words: asked for a row still Irregular after the plain ends and starts.
 */
export function routePartwayEdge(features: readonly ShapeProperties[], period: TimePeriod, earlyBuses = false): PartwayEdge | undefined {
  if (period === 'all') return undefined;
  const k = period as PeriodKey;
  const byDirection = mainRowByDirection(features);
  let worstNow = -Infinity, worstRunning = -Infinity;
  let pick: PartwayEdge | undefined;
  for (const p of byDirection.values()) {
    const now = directionReading(p)?.value(k);
    // CIV-6903: nor does a list name one direction's early buses where another runs in the period with no figure of its own (MTA Bus BM4).
    if (now == null && earlyBuses && runsIn(p, k)) return undefined;
    if (now == null) continue;
    const edge = partwayEdgeOf(p, k, earlyBuses);
    const running = edge ? edge.every : now;
    worstNow = Math.max(worstNow, now);
    worstRunning = Math.max(worstRunning, running);
    if (edge && (!pick || edge.every > pick.every || (edge.every === pick.every && laterEnd(edge, pick)))) pick = edge;
  }
  if (!pick || !(worstRunning < worstNow) || tierOfHeadway(worstRunning) === 'infrequent') return undefined;
  // The time is the edged direction's: where another direction runs slower all along, in another tier (TransLink 250 Saturday AM
  // peak: every 16 from 7:08 AM one way, every 30 the other), "every 30 min from 7:08 AM" would be wrong, so the row keeps its words.
  if (tierOfHeadway(pick.every) !== tierOfHeadway(worstRunning)) return undefined;
  // CIV-6903: routeWideEdge leaves a start with buses before it alone, so its check is made here: a direction already running steadily
  // before the time would make "At 9:46 AM, then every 40 min from 11:21 AM" wrong for the route.
  // Nor do the words change on the way: another direction's longer wait beside these buses would be words no card row has (OC Transpo 24).
  const early = pick;
  if (earlyBuses && (early.before == null || early.every !== worstRunning || [...byDirection.values()].some(p => minutesPast(p, k, early) > worstRunning))) return undefined;
  return routeWideEdge(features, period, { ...copyPeriodEdge({ ...pick, every: worstRunning }), ...(pick.partOfRoute ? { partOfRoute: true as const } : {}) });
}

/** An end later than the other's (or, for starts, an earlier start); an end wins over a start. */
function laterEnd(a: PeriodEdge, b: PeriodEdge): boolean {
  if (a.until != null) return b.until == null || a.until > b.until;
  return b.until == null && a.from != null && b.from != null && a.from < b.from;
}


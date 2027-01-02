/**
 * #2109 (CIV-3852 option 2): at each stop, per period, the pooled value of the departures that go to a row's destination, for
 * the stop card's destination rows. A row's destination is its headsign; its departures are the headsign's own trips (undrawn
 * patterns included) and any trip of another headsign that ENDS at the same stop as the headsign's trips (the same destination
 * under another name: RIPTA 60 "via E Main Rd" and "via W Main Rd"). A trip that only passes that stop on its way elsewhere is
 * never pooled (LA Metro 78: Terminal 28 trips pass Grand / Venice, but they are not Grand / Venice trips), and a short turn that
 * ends before it is out.
 */
import { PERIOD_MINUTES as PERIODS, type PeriodKey } from '../shared/config.js';
import { periodHeadwayInWindow } from './headway-utils.js';
import { departuresInWindow } from './headway/windows.js';
import { edgeHasTimes, type PeriodEdge } from '../shared/periodEdge.js';
import type { StopEdgesByPeriod, StopPeriodEdge } from '../shared/stopEdges.js';
import { ownEdgesAtStop } from './stretchPeriods.js';
import type { TripVisit } from './tripSets.js';

type Visit = TripVisit & { seq: number };
type TowardEntry = { minutes: number; headsign: string | null; endStop: string | null };
type TowardIndex = { terminal: Map<string, string>; byStop: Map<string, TowardEntry[]> };

export function createStopDeparturesToward(
  stretchVisitsByGroup: ReadonlyMap<string, ReadonlyMap<string, readonly Visit[]>>,
  stretchTripHeadsign: ReadonlyMap<string, ReadonlyMap<string, string | null>>,
  /** How many drawn patterns (features) the row's headsign has in its route direction day: more than one splits its trips. */
  patternsOf: (gKey: string, headsign: string) => number,
) {
  const indexByGroup = new Map<string, TowardIndex>();
  // Per route-direction-day group, each stop's boarding departures with the trip's headsign and where the trip ends, from the same
  // visits as stopDepsByGroup (undrawn patterns included). Built once per group, on first read.
  const towardIndex = (gKey: string): TowardIndex => {
    let index = indexByGroup.get(gKey);
    if (index) return index;
    const byStop = new Map<string, TowardEntry[]>();
    const endCounts = new Map<string, Map<string, number>>();
    const heads = stretchTripHeadsign.get(gKey);
    for (const [tripKey, visits] of stretchVisitsByGroup.get(gKey) ?? []) {
      const ordered = [...visits].sort((a, b) => a.seq - b.seq);
      const headsign = heads?.get(tripKey) ?? null;
      const positions = new Map<string, number>();
      ordered.forEach((v, i) => { if (!positions.has(v.stopId)) positions.set(v.stopId, i); });
      const last = ordered[ordered.length - 1];
      const endStop = last?.stopId ?? null;
      if (headsign && endStop) {
        const counts = endCounts.get(headsign) ?? new Map<string, number>();
        counts.set(endStop, (counts.get(endStop) ?? 0) + 1);
        endCounts.set(headsign, counts);
      }
      ordered.forEach((v, i) => {
        if (v.counted === false || v.final === true || positions.get(v.stopId) !== i) return;
        let list = byStop.get(v.stopId);
        if (!list) { list = []; byStop.set(v.stopId, list); }
        list.push({ minutes: v.minutes, headsign, endStop });
      });
    }
    // A destination's end stop: where most of its trips end.
    const terminal = new Map<string, string>();
    for (const [headsign, counts] of endCounts) terminal.set(headsign, [...counts].sort((a, b) => b[1] - a[1])[0][0]);
    index = { terminal, byStop };
    indexByGroup.set(gKey, index);
    return index;
  };
  /**
   * Written where the row's departures are fewer than every departure at the stop in the period and the value differs from the
   * stop's published one; and, for a headsign split over several drawn patterns (each pattern's own value counts only part of its
   * trips, so the card cannot read it), wherever the row has departures. Most stops carry nothing.
   */
  return (gKey: string, headsign: string | null, stopIds: readonly string[], published: Record<string, Partial<Record<PeriodKey, number>>>,
    /** CIV-7566: hears the departures behind each stop's destination number. */
    onToward?: (stopId: string, departures: readonly number[]) => void) => {
    if (!headsign) return null;
    const { terminal, byStop } = towardIndex(gKey);
    const end = terminal.get(headsign);
    const split = patternsOf(gKey, headsign) > 1;
    const out: Record<string, Partial<Record<PeriodKey, number>>> = {};
    for (const stopId of stopIds) {
      const entries = byStop.get(stopId);
      if (!entries) continue;
      onToward?.(stopId, entries.filter(e => e.headsign === headsign || (end != null && e.endStop === end)).map(e => e.minutes));
      for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
        const { start, end: periodEnd } = PERIODS[pk];
        const all = entries.filter(e => e.minutes >= start && e.minutes <= periodEnd);
        const toward = all.filter(e => e.headsign === headsign || (end != null && e.endStop === end));
        if (toward.length === 0) continue;
        if (!split && toward.length === all.length) continue;
        const value = periodHeadwayInWindow(toward.map(e => e.minutes).sort((a, b) => a - b), pk);
        if (value == null || (!split && value === published[stopId]?.[pk])) continue;
        (out[stopId] ??= {})[pk] = value;
      }
    }
    return Object.keys(out).length > 0 ? out : null;
  };
}


function periodSpans(departures: readonly number[]): Partial<Record<PeriodKey, StopPeriodEdge>> {
  const out: Partial<Record<PeriodKey, StopPeriodEdge>> = {};
  for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
    const t = departuresInWindow([...departures].sort((a, b) => a - b), PERIODS[pk].start, PERIODS[pk].end, false);
    if (t.length > 0) out[pk] = [t[0], t[t.length - 1], t.length];
  }
  return out;
}

/**
 * CIV-7591: where some of a row's own buses end at a stop (`served` holds them, `leaving` doesn't), the first and last that leave and how many,
 * with their own late start or early end, for each part of the day that loses one. Null where none does. Overnight is left as it is.
 */
export function leavingEdges(served: readonly number[], leaving: readonly number[]): StopEdgesByPeriod | null {
  const all = periodSpans(served), left = periodSpans(leaving), out: StopEdgesByPeriod = {};
  let own: ReturnType<typeof ownEdgesAtStop> | undefined;
  for (const pk of Object.keys(all) as PeriodKey[]) {
    if (pk === 'overnight' || (left[pk]?.[2] ?? 0) === all[pk]![2]) continue;
    out[pk] = left[pk] ?? [0, 0, 0];
    const edge = left[pk] ? (own ??= ownEdgesAtStop(leaving))[pk] : undefined;
    if (edge) (out.ownEdge ??= {})[pk] = edge;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Whether the stop card's words at a stop would differ from the measuring stop's: the trip count, the hours the trips run in, or a plain late start's first bus or early end's last bus. */
function wordsDiffer(span: StopPeriodEdge, ref: StopPeriodEdge | undefined, edge: PeriodEdge | undefined): boolean {
  if (!ref || span[2] !== ref[2]) return true;
  const hour = (minutes: number) => Math.floor(minutes / 60);
  if (hour(span[0]) !== hour(ref[0]) || hour(span[1]) !== hour(ref[1])) return true;
  if (!edge || edge.then != null || edge.before != null) return false;
  return (edge.from != null && span[0] !== ref[0]) || (edge.until != null && span[1] !== ref[1]);
}

/** CIV-7590: whether a stop's own late start or early end gives exactly the measuring stop's words: the same wait and the same times (slowdowns have ownEdge). */
const sameEdgeWords = (here: PeriodEdge | undefined, ref: PeriodEdge): boolean =>
  here != null && here.every === ref.every && here.from === ref.from && here.until === ref.until
  && here.then == null && here.before == null;

/**
 * CIV-4437 (#2272): per stop and period, the row's own departures there (first, last, count), for the stop card's and the
 * MCP's from / until words and trip counts at any stop, which otherwise read the row's measuring stop. Display only: no
 * figure reads it. Sparse: written only where the stop's words would differ from the measuring stop's (wordsDiffer: Metro
 * Transit Gold line toward Woodbury, Late, "every 30 until": its last bus leaves Etna St at 12:26 AM, Tamarack Rd at 12:40 AM).
 * CIV-4841: a stop the row leaves from on other periods but not in this one, while its measuring stop has trips then, gets
 * [0, 0, 0], so the stop card never borrows the measuring stop's count (CyRide 2 toward Ontario / California, Late: no bus at
 * 5102268, one at 23:01 at the measuring stop, and the card read "1 trip"). A stop with no departures of its own at all (a
 * parent station whose platforms hold them) gets none. CIV-5413: a period whose measuring-stop edge is a slowdown or slow
 * start gets the stop's own such edge (ownEdge), read from its own trips.
 * CIV-6520: `everyStop` for a row read on its own path (splitPathStop): its measuring stop sees only some of its buses, so nothing at another stop
 * may be taken from there. Each stop gets its own departures, and its own edge where the measuring stop has none (Citilink 41 at stop 90, weekday
 * PM peak: "every 30 min until 4:38 PM, then every 60 min", not a bare "every 30"). The measuring stop gets its departures too: the row's hours are
 * its buses' first stop's (COLTS 52 at 2496, weekday AM peak, 6:03 and 7:03, read "2 trips from 7–9 AM").
 * CIV-7587: a stop on only some of the paths a row reads together (`onlySomePaths`) gets its own edge too: the measuring stop,
 * which every path passes, can start later or end earlier than it.
 * CIV-7590: `same` marks a period where the stop's own times give exactly the measuring stop's from / until words. Same hours and count but
 * another wait: nothing is written, so the card keeps its number and never pairs this stop's time with the measuring stop's wait.
 * CIV-7670: a tail row can be measured at a stop only some of its buses reach (`rowTripsIn`, the row's own trips in a period). Where it has more
 * than that stop, the measuring stop gets its departures too, or its card has no hours to give: Yuma's 5 at 509, "1 trip from 7–8 AM".
 */
export function stopPeriodEdges(
  depsAtStop: ReadonlyMap<string, readonly number[]>,
  measuringStop: string,
  measuringEdges: Partial<Record<PeriodKey, PeriodEdge>>,
  stopIds: readonly string[],
  everyStop = false,
  onlySomePaths: (stopId: string) => boolean = () => false,
  rowTripsIn?: (period: PeriodKey) => number,
): Record<string, StopEdgesByPeriod> | null {
  const atMeasuring = periodSpans(depsAtStop.get(measuringStop) ?? []);
  const out: Record<string, StopEdgesByPeriod> = {};
  for (const stopId of stopIds) {
    if (stopId === measuringStop && !everyStop) {
      for (const [pk, span] of Object.entries(atMeasuring) as [PeriodKey, StopPeriodEdge][]) if (rowTripsIn && rowTripsIn(pk) > span[2]) (out[stopId] ??= {})[pk] = span;
      continue;
    }
    const deps = depsAtStop.get(stopId);
    if (!deps || deps.length === 0) continue;
    const spans = periodSpans(deps);
    let own: ReturnType<typeof ownEdgesAtStop> | undefined;
    for (const [pk, span] of Object.entries(spans) as [PeriodKey, StopPeriodEdge][]) {
      const refEdge = measuringEdges[pk];
      if (everyStop || wordsDiffer(span, atMeasuring[pk], refEdge)) (out[stopId] ??= {})[pk] = span;
      else if (refEdge && edgeHasTimes(refEdge) && refEdge.then == null && refEdge.before == null
        && sameEdgeWords((own ??= ownEdgesAtStop(deps))[pk], refEdge)) ((out[stopId] ??= {}).same ??= []).push(pk);
      // CIV-5390: no trips at the measuring stop in this period, so no edge was read for it there; read it here, by the same rule.
      // CIV-5413 (#1647): the measuring stop's edge is a slowdown or a slow start ("every 31 min until 8:54 PM, then every 60
      // min"), whose time is that stop's clock, not this one's; read this stop's own by the same rule, so the stop card and the
      // MCP keep the slowdown with this stop's time (OC Transpo 19 at Hurdman read a bare "every 31").
      const slowEdge = measuringEdges[pk]?.then != null || measuringEdges[pk]?.before != null;
      // CIV-7587: the route changes path partway through the day, so this stop's first or last bus isn't the measuring stop's:
      // Lexington 1 at stop 1630, weekday Midday, every 35 min until 12:12 PM, where its other path runs on.
      const noneRead = everyStop || !atMeasuring[pk] || onlySomePaths(stopId);
      if (noneRead || slowEdge) {
        const edge = (own ??= ownEdgesAtStop(deps))[pk];
        if (edge && (noneRead || edge.then != null || edge.before != null)) ((out[stopId] ??= {}).ownEdge ??= {})[pk] = edge;
      }
    }
    for (const pk of Object.keys(atMeasuring) as PeriodKey[]) if (!spans[pk]) (out[stopId] ??= {})[pk] = [0, 0, 0];
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * CIV-5405 (Ryan, 2026-12-13, picked 1: "Read the end time at a stop those trips do pass"): for each period with no trips at a
 * row's measuring stop, the row's own late start or early end read at the stop where most of its trips pass in that period
 * (ties: the earlier stop on the row), with that stop. Words only (rowSubstituteEdge): the row's figures still come from its
 * stretch, and the stop card never reads this as the row running anywhere. Skipped: a period where the row counts none of its
 * own trips (its words would describe service its figures don't show), and one where the words claim more trips than the
 * chosen stop has (an "every 18 until" over a span of 6 against 4 there).
 */
export function substituteMeasuringEdges(
  depsAtStop: ReadonlyMap<string, readonly number[]>,
  measuringStop: string,
  stopOrder: readonly string[],
  ownTripsInPeriod: (period: PeriodKey) => number,
): Partial<Record<PeriodKey, PeriodEdge & { stop: string }>> {
  const atMeasuring = periodSpans(depsAtStop.get(measuringStop) ?? []);
  const out: Partial<Record<PeriodKey, PeriodEdge & { stop: string }>> = {};
  const spansByStop = stopOrder.map(id => [id, periodSpans(depsAtStop.get(id) ?? [])] as const);
  for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
    if (pk === 'overnight' || atMeasuring[pk] || ownTripsInPeriod(pk) === 0) continue;
    let best: string | null = null; let most = 0;
    for (const [id, spans] of spansByStop) { const n = spans[pk]?.[2] ?? 0; if (n > most) { most = n; best = id; } }
    if (!best) continue;
    const edge = ownEdgesAtStop(depsAtStop.get(best) ?? [])[pk];
    if (!edge || (edge.from == null && edge.until == null)) continue;
    const span = edge.until != null ? edge.until - PERIODS[pk].start : PERIODS[pk].end - edge.from!;
    if (edge.every > 0 && Math.floor(span / edge.every) + 1 > most) continue;
    out[pk] = { ...edge, stop: best };
  }
  return out;
}

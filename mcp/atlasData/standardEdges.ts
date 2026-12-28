/**
 * CIV-4813 (Ryan, 2026-12-09, picked 1: "1 then look into the 6?"): route_standards counts a period's first and last waits
 * (CIV-238, shared/edgeWaits.ts) for any stated frequency, not only the map's five, and for the part of a period a clock
 * span cuts ("6 AM to midnight": the wait from the last trip to midnight). route_standards only; the map is unchanged.
 * The waits are read from the route's trip starts in the published timetable. CIV-7471: at a clock span's own ends each direction is
 * read alone, on its trips over the whole route (directionWaits); standardEdgeMisses, both directions together, is left for a
 * period's own ends at a frequency the map doesn't grade, and for a timetable that doesn't say which way each trip goes.
 */
import { edgeWaitBreaks } from '../../shared/edgeWaits';
import { EDGE_GAP_ALLOWANCE_MINUTES, nearMissGrace, violationShareFor, edgeWaitBit } from '../../shared/rules/frequency';
import { wholeRouteTrips, type RouteDayTrip } from '../../shared/timetable';
import { PERIOD_MINUTES } from '../../shared/config';
import type { PeriodKey } from '../../shared/config';

/** One wait that breaks the standard: where, which side, and the wait. */
export interface EdgeMiss { window: { start: number; end: number }; side: 'open' | 'close'; wait: number; trip: number | null }

/**
 * The first and last waits that break "every `every`" for one route. `tested`: the whole periods tested (checked here only
 * for a frequency the map doesn't grade, whose own filter already counts them). `span`: a clock span; where it cuts a
 * period, the cut part is read with the tested period next to it, counting only the span's own edge there.
 */
export function standardEdgeMisses(times: readonly number[], tested: readonly PeriodKey[], every: number, span: { start: number; end: number } | null): EdgeMiss[] {
  const share = violationShareFor(every);
  const out: EdgeMiss[] = [];
  const sideMisses = (start: number, end: number, sides: { open: boolean; close: boolean }) => {
    if (!edgeWaitBreaks(times, start, end, every, share, sides)) return;
    const t = times.filter(x => x >= start && x < end);
    for (const side of ['open', 'close'] as const) {
      if (!sides[side] || !edgeWaitBreaks(times, start, end, every, share, { open: side === 'open', close: side === 'close' })) continue;
      out.push(side === 'open'
        ? { window: { start, end }, side, wait: t[0] - start, trip: t[0] ?? null }
        : { window: { start, end }, side, wait: end - t[t.length - 1], trip: t[t.length - 1] ?? null });
    }
  };
  if (edgeWaitBit(every) == null) for (const k of tested) sideMisses(PERIOD_MINUTES[k].start, PERIOD_MINUTES[k].end, { open: true, close: true });
  if (span && tested.length) {
    const first = Math.min(...tested.map(k => PERIOD_MINUTES[k].start)), last = Math.max(...tested.map(k => PERIOD_MINUTES[k].end));
    // The cut part before the first tested period, with that period; the cut part after the last one, with that period.
    if (span.start < first) { const k = tested.find(p => PERIOD_MINUTES[p].start === first)!; sideMisses(span.start, PERIOD_MINUTES[k].end, { open: true, close: false }); }
    if (span.end > last) { const k = tested.find(p => PERIOD_MINUTES[p].end === last)!; sideMisses(PERIOD_MINUTES[k].start, span.end, { open: false, close: true }); }
  }
  return out;
}

/**
 * CIV-7471: a first or last wait that breaks the standard one way: the counted trip it runs to or from, and the other trips in the gap (`others`). `beyond`: the
 * nearest counted trip outside the hours on that side (LA Metro 108's 7:01 PM, for hours that end at 7), so "last" is never said of a whole day it isn't true of.
 * `restOfDay`: every other trip of the day past `trip` on that side. `branch`: `trip` runs a branch, not the main route (Baltimore light rail's Penn-Camden shuttle).
 */
export interface DirectionMiss { side: 'open' | 'close'; wait: number; trip: RouteDayTrip; others: RouteDayTrip[]; beyond: number | null; restOfDay: RouteDayTrip[]; branch?: boolean }
/** One direction's reading: `misses` over the whole route; `noWhole`, trips in the hours but none over the whole route; `mainPart`, the waits that miss only for the longer trips; `noLonger`, a longer trip's ends where none runs in the hours. */
export interface DirectionWaits { dir: number; misses: DirectionMiss[]; noWhole: boolean; mainPart: DirectionMiss[]; noLonger: number | null }

/** The first and last waits of the hours that break "every `every`" for the `counted` trips of one direction (`all`: every trip of it that day, sorted). */
function missedWaits(counted: readonly RouteDayTrip[], all: readonly RouteDayTrip[], span: { start: number; end: number }, every: number, forced?: 'open' | 'close'): DirectionMiss[] {
  const inHours = (x: RouteDayTrip) => x.start >= span.start && x.start < span.end;
  const own = counted.filter(inHours), first = own[0], last = own[own.length - 1];
  // A true start or end of service keeps the one 10-minute allowance (shared/edgeWaits.ts); an ordinary wait keeps the near-miss grace.
  const trueOpen = counted[0].start >= span.start, trueClose = counted[counted.length - 1].start < span.end;
  const times = [...(trueOpen ? [] : [span.start - 1]), ...all.filter(x => x.start >= first.start && x.start <= last.start).map(x => x.start), ...(trueClose ? [] : [span.end])];
  const breaks = (wait: number, isTrue: boolean, open: boolean) => wait > every + (isTrue ? EDGE_GAP_ALLOWANCE_MINUTES : nearMissGrace(every))
    || edgeWaitBreaks(times, span.start, span.end, every, violationShareFor(every), { open, close: !open });
  const out: DirectionMiss[] = [];
  if (forced === 'open' || (!forced && breaks(first.start - span.start, trueOpen, true))) out.push({ side: 'open', wait: first.start - span.start, trip: first, others: all.filter(x => inHours(x) && x.start < first.start), beyond: counted.filter(x => x.start < span.start).at(-1)?.start ?? null, restOfDay: all.filter(x => x.start < first.start) });
  if (forced === 'close' || (!forced && breaks(span.end - last.start, trueClose, false))) out.push({ side: 'close', wait: span.end - last.start, trip: last, others: all.filter(x => inHours(x) && x.start > last.start), beyond: counted.find(x => x.start >= span.end)?.start ?? null, restOfDay: all.filter(x => x.start > last.start) });
  return out;
}

/**
 * CIV-7471 (Strategy, 2026-12-25 to 27): each direction's first and last waits in a clock span, on its trips over the whole route at the
 * time they leave their first stop. A direction with no trip at all in the hours is left as it was: not read here. `together`: the sides
 * that miss with both directions read together. Neither way alone can wait less, so where no way misses there by itself (Manhattan's
 * M102, 20 min to midnight), the way that waits longest carries the miss: this reading never turns a miss into a pass.
 */
export function directionWaits(trips: readonly RouteDayTrip[], span: { start: number; end: number }, every: number, together: readonly ('open' | 'close')[] = []): DirectionWaits[] {
  const out: DirectionWaits[] = [];
  for (const dir of [...new Set(trips.map(x => x.dir))].sort((a, b) => a - b)) {
    const all = trips.filter(x => x.dir === dir), inHours = (x: RouteDayTrip) => x.start >= span.start && x.start < span.end;
    if (!all.some(inHours)) continue;
    const { whole, longer, branches } = wholeRouteTrips(all), noWhole = !whole.some(inHours);
    const misses = noWhole ? [] : missedWaits(whole, all, span, every).map(m => ({ ...m, branch: branches.includes(m.trip) })), noLonger = longer && !longer.some(inHours) ? longer[0].ends : null;
    out.push({ dir, misses, noWhole, mainPart: longer && noLonger == null ? missedWaits(longer, all, span, every) : [], noLonger });
  }
  for (const side of new Set(together)) {
    if (out.some(w => w.noWhole || w.misses.some(m => m.side === side))) continue;
    const ways = out.map(w => { const all = trips.filter(x => x.dir === w.dir), { whole, branches } = wholeRouteTrips(all), m = missedWaits(whole, all, span, every, side)[0]; return { w, m: { ...m, branch: branches.includes(m.trip) } }; });
    const longest = ways.sort((a, b) => b.m.wait - a.m.wait)[0];
    if (longest) longest.w.misses.push(longest.m);
  }
  return out;
}

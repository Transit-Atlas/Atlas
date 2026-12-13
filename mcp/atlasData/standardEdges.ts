/**
 * CIV-4813 (Ryan, 2026-12-09, picked 1: "1 then look into the 6?"): route_standards counts a period's first and last waits
 * (CIV-238, shared/edgeWaits.ts) for any stated frequency, not only the map's five, and for the part of a period a clock
 * span cuts ("6 AM to midnight": the wait from the last trip to midnight). route_standards only; the map is unchanged.
 * The waits are read from the route's trip starts in the published timetable, both directions together.
 */
import { edgeWaitBreaks } from '../../shared/edgeWaits';
import { violationShareFor, edgeWaitBit } from '../../shared/rules/frequency';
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

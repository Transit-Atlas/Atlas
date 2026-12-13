/**
 * CIV-238 (Ryan, 2026-11-19: "1"): the wait from a period's start to its first bus, and from its last bus to the period's
 * end, counts like any other gap between buses, under the settled near-miss allowance (FREQUENCY_RULES table A). A true
 * start or end of service (no bus on the other side of the boundary all day) keeps the approved 10 minutes over the
 * grade, using one near-miss slot (DECISIONS: "one 10-minute allowance per true service edge"). It replaces the
 * 60-minute / 8x edge allowance (33758d8b, never approved). Night Service keeps its own 60 (CIV-1198) and is not read here.
 *
 * Returns a bit mask over PUBLIC_TIER_MAXES: bit i is set when the stretch's gaps between buses pass grade
 * PUBLIC_TIER_MAXES[i] on their own but the period fails it once its edge waits count. The filter fails a route at that
 * grade (shared/tileFilterExprs.ts); the route's own numbers are unchanged.
 */
import { EDGE_GAP_ALLOWANCE_MINUTES, GRACE_MINUTES, GRACE_PERCENT, PUBLIC_TIER_MAXES, VIOLATION_PERCENT, VIOLATION_PERCENT_BY_TIER } from './rules/frequency.js';
import { determineTier } from './tierDeterminer.js';

/** `times`: the stretch's departures (minutes, sorted, the day's whole list); [start, end): the period window. */
export function edgeWaitFailMask(times: readonly number[], start: number, end: number): number {
  let mask = 0;
  PUBLIC_TIER_MAXES.forEach((n, bit) => { if (edgeWaitBreaks(times, start, end, n, VIOLATION_PERCENT_BY_TIER[n] ?? VIOLATION_PERCENT)) mask |= 1 << bit; });
  return mask;
}

/**
 * True when the window's gaps between buses pass "every `n`" on their own but fail it once its first and last waits count,
 * under the same allowances as the mask above. `edges` names the waits that count (CIV-4813: route_standards counts only a
 * clock span's own edges where the span cuts a part of the day); both by default. `violationShare`: the near-miss share.
 */
export function edgeWaitBreaks(times: readonly number[], start: number, end: number, n: number, violationShare: number, edges: { open: boolean; close: boolean } = { open: true, close: true }): boolean {
  const t = times.filter(x => x >= start && x < end);
  if (t.length === 0) return false;
  const internal = t.slice(1).map((x, i) => x - t[i]);
  const open = t[0] - start;
  const close = end - t[t.length - 1];
  const trueOpen = !times.some(x => x < start);
  const trueClose = !times.some(x => x >= end);
  const passes = (gaps: number[], edgeSlots: number) =>
    determineTier(gaps, t.length, 0, [n], GRACE_MINUTES, 0, GRACE_PERCENT, VIOLATION_PERCENT, { [n]: violationShare }, edgeSlots) === String(n);
  if (!passes(internal, 0)) return false;
  const grace = Math.max(GRACE_MINUTES, Math.round(n * GRACE_PERCENT));
  const gaps = [...internal];
  let slots = 0;
  let hard = false;
  for (const [wait, isTrue, counts] of [[open, trueOpen, edges.open], [close, trueClose, edges.close]] as const) {
    if (!counts || wait <= 0) continue;
    if (!isTrue || wait <= n + grace) gaps.push(wait);
    else if (wait <= n + EDGE_GAP_ALLOWANCE_MINUTES) slots++;
    else hard = true;
  }
  return hard || !passes(gaps, slots);
}

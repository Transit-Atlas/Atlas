/**
 * CIV-5419 (Ryan, 2026-12-13, picked 1: "When a planner's time span covers part of a period, Atlas checks the covered hours
 * of that period against the same standard, instead of skipping it."): route_standards grades the covered window of a
 * period a clock span only partly overlaps (TTC 504 against 7 AM-7 PM every 10: the AM peak's 7-9 AM runs every 13).
 *
 * Each direction is graded alone, from its departures at the route's measuring stop (never both directions pooled, which
 * halves the gaps), by the shared band test the pipeline grades a direction with (determineTierWithEdgeGapAllowance, as
 * terminalReadings.ts calls it, with DEFAULT_CRITERIA's values), the standard's minutes as the one tier. The band test counts the
 * day's true first and last trips as its edge allowance (the raw times are the whole day's); it never sees the wait from a
 * span's cut to the first trip inside it, so standardEdgeMisses' first and last waits (CIV-4813) stay beside this and
 * nothing is counted twice. A direction with fewer than two trips in the window has no gap to grade and is not failed here
 * (CIV-4787: late starts and early ends are named, never failed); its edge waits are still checked.
 */
import { determineTierWithEdgeGapAllowance } from '../../shared/tierDeterminer';
import { GRACE_MINUTES, GRACE_PERCENT, MAX_GRACE_VIOLATIONS, VIOLATION_PERCENT, VIOLATION_PERCENT_BY_TIER } from '../../shared/rules/frequency';
import { PERIOD_MINUTES, type PeriodKey } from '../../shared/config';
import type { DayName, DayType } from '../../shared/rules/days';

// The pipeline's DEFAULT_CRITERIA values, from the shared rules: pipeline/ and types/ are not in the Vercel build, so the
// MCP can't import DEFAULT_CRITERIA itself; it reads the same shared values (shared/rules/frequency), as pipeline/defaults.ts does.

/** One direction's departures on the day at the stop it is read at, sorted; `label` names where it goes. */
export interface DirectionTimes { label: string; times: readonly number[]; source: 'measuring stop' | 'trip starts' }
export interface PartialMiss { period: PeriodKey; window: { start: number; end: number }; direction: string; typical: number; longest: number; trips: number }

/** The part of a period a span covers, or null where it covers all of it or none. */
export function coveredWindow(period: PeriodKey, span: { start: number; end: number }): { start: number; end: number } | null {
  const p = PERIOD_MINUTES[period];
  const start = Math.max(p.start, span.start), end = Math.min(p.end, span.end);
  return end > start && (start > p.start || end < p.end) ? { start, end } : null;
}

export function partialPeriodMisses(directions: readonly DirectionTimes[], periods: readonly PeriodKey[], span: { start: number; end: number }, every: number, day: DayType, mode: string): PartialMiss[] {
  const out: PartialMiss[] = [];
  const dayName = (day === 'Weekday' ? 'Wednesday' : day) as DayName;
  for (const period of periods) {
    const window = coveredWindow(period, span);
    if (!window) continue;
    for (const d of directions) {
      // Unique times, as terminalReadings reads them: a repeated minute would read as a zero gap and loosen the allowance.
      const inside = [...new Set(d.times.filter(t => t >= window.start && t < window.end))].sort((a, b) => a - b);
      if (inside.length < 2) continue;
      const gaps = inside.slice(1).map((t, i) => t - inside[i]);
      const tier = determineTierWithEdgeGapAllowance(gaps, inside.length, inside[inside.length - 1] - inside[0], [every],
        GRACE_MINUTES, MAX_GRACE_VIOLATIONS, GRACE_PERCENT, VIOLATION_PERCENT,
        { rawDepartureTimes: [...new Set(d.times)].sort((a, b) => a - b), analysisTimes: inside, day: dayName, routeType: mode }, VIOLATION_PERCENT_BY_TIER);
      if (tier === String(every)) continue;
      const sorted = [...gaps].sort((a, b) => a - b);
      out.push({ period, window, direction: d.label, typical: sorted[Math.floor(sorted.length / 2)], longest: sorted[sorted.length - 1], trips: inside.length });
    }
  }
  return out;
}

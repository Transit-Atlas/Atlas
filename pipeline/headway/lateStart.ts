import { HEADLINE_MIN_DEPARTURES, medianHeadwayInWindow } from './windows.js';
import { isSustainedHeadway } from './sustained.js';

/**
 * CIV-5566: a period whose service starts late and then runs steadily. `t` are the period's departures
 * (departuresInWindow, end excluded), `all` every departure of the day for the cross-edge check. Passes when
 * the wait from the period's start to its first departure is the period's longest wait on its own (not tied
 * with the wait after the last departure), every gap after the first departure is shorter, those gaps pass
 * the steadiness test, and service doesn't run on across the period's start at the same spacing (CIV-3121).
 * One test for the card's "every N from <time>" (periodEdges.ts) and the period's wait, which then starts at
 * the first trip (computePeriodCoverageHeadways), so the label always shows where the wait leaves the lead out.
 * Builds on Ryan's rule of 2026-12-11 (CIV-4372/5484): "The wait before the first bus or after the last bus
 * is never counted as a gap."
 */
export function lateStartRun(t: readonly number[], start: number, end: number, all: readonly number[] = t): { from: number; every: number } | null {
  if (t.length < HEADLINE_MIN_DEPARTURES) return null;
  const gaps = t.slice(1).map((x, i) => x - t[i]);
  const lead = t[0] - start;
  const trail = end - t[t.length - 1];
  const inner = Math.max(...gaps);
  // The wait is rounded up to whole minutes; frequencies.txt spacing can leave fractional times.
  const value = Math.ceil(Math.max(lead, trail, inner));
  if (Math.ceil(lead) !== value || Math.ceil(trail) === value || inner >= value) return null;
  const every = medianHeadwayInWindow([...t], start, end, HEADLINE_MIN_DEPARTURES, true);
  if (every == null || every <= 0 || !isSustainedHeadway(gaps, every)) return null;
  const prev = Math.max(-Infinity, ...all.filter(x => x < t[0] && x < start));
  if (Number.isFinite(prev) && isSustainedHeadway([t[0] - prev, ...gaps], every)) return null;
  return { from: t[0], every };
}

/** The period's wait from its first trip: the longest of its gaps and the wait after its last trip (CIV-5566). */
export function waitFromFirstTrip(t: readonly number[], end: number): number {
  let worst = end - t[t.length - 1];
  for (let i = 1; i < t.length; i++) worst = Math.max(worst, t[i] - t[i - 1]);
  return Math.ceil(worst);
}

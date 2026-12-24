/**
 * CIV-7101: a dry run pinned to a past week (run_at) reads the zip in service that week, which is older than the live site's. Every check
 * that holds an agency for being behind the live data then held 61 of 669, TTC and CTA among them, though a dry run publishes nothing.
 */
import { runNow } from '../shared/runClock.js';
import type { GateFlag, GateFlagName } from './releaseDiffRules.js';

/** A run's own start is pinned too (rebuild-release.yml), so only a pin well before the real time is a past week. */
const PAST_AFTER_MS = 12 * 3_600_000;

export function isPastWeekRun(realNow: Date = new Date()): boolean {
  return realNow.getTime() - runNow().getTime() > PAST_AFTER_MS;
}

/** The held flags that only say the output has less than live, or another timetable. An ended, empty, misplaced or duplicate feed still holds. */
const AGAINST_LIVE: ReadonlySet<GateFlagName> = new Set(['drop', 'ordinary-drop', 'mode-lost', 'headway-shift', 'headway-lost', 'line-lost', 'day-lost']);

/** The gate's flags for a past week: a difference from live is listed, not held. */
export function listLiveDifferences(flags: readonly GateFlag[]): GateFlag[] {
  return flags.map(f => (f.level === 'red' && AGAINST_LIVE.has(f.flag) ? { ...f, level: 'yellow' as const, message: `${f.message}; not held: this dry run reads a past week` } : f));
}

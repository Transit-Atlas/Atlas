import { GRACE_MINUTES, GRACE_PERCENT, violationShareFor } from '../../shared/rules/frequency';
import { determineTier } from '../../shared/tierDeterminer';
import { PERIOD_KEYS, PERIOD_LABELS, PERIOD_MINUTES } from '../../shared/rules/periods';
import type { PeriodFigure } from '../../shared/mcpStore';
import { shownMeets } from './figures';

/** A number needs three buses, so two waits. */
const FEWEST_BUSES = 3;

/** The most buses in one stretch that is itself within `every`, by the grades' own test (determineTier): its few near misses, and as many buses as the limit takes, so every 12 min is never "every 10". */
function longestRun(at: readonly number[], every: number): number {
  let best = 0;
  for (let from = 0; at.length - from > best; from++) for (let to = at.length; to - from > best; to--) {
    const run = at.filter((_, i) => i >= from && i < to), waits = run.flatMap((t, i) => (i ? [t - run[i - 1]] : []));
    if (run.length < FEWEST_BUSES || determineTier(waits, run.length, run.at(-1)! - run[0], [every], GRACE_MINUTES, 0, GRACE_PERCENT, violationShareFor(every)) === String(every)) best = run.length;
  }
  return best;
}

type Figure = Pick<PeriodFigure, 'period' | 'shown' | 'leaves'>;

/**
 * CIV-7718 (Strategy, 2026-12-28): where a list gives a route's trips instead of a wait, the waits between those trips decide, never the words. True where every
 * wait each way is within `every`, and so are the waits from the start of the part of the day to the first trip and from the last to its end
 * (Miami's MIA Mover, 2–6 AM). Words that give a wait are read as before.
 */
export function figureMeets(f: Figure, every: number): boolean {
  if (shownMeets(f.shown, every)) return true;
  const part = PERIOD_MINUTES[PERIOD_KEYS.find(k => PERIOD_LABELS[k] === f.period)!];
  const ways = f.leaves?.filter(({ at }) => at.length) ?? [];
  return ways.length > 0 && ways.every(({ at }) => at.length >= FEWEST_BUSES && [part.start, ...at, part.end].every((t, i, all) => i === 0 || t - all[i - 1] <= every));
}

/**
 * CIV-7718 (Strategy, 2026-12-28): "A route meets a frequency for part of the period only when, each way it runs then, more than half its buses leave in one
 * stretch within the limit. That stretch must have at least 3 buses, and as many as the limit takes." STO 55 on weekday mornings comes every 13 min one way,
 * and has 4 buses the other, up to 64 min apart. Null where the list's own words are the route's, so they decide.
 */
export function partMeets(f: Figure, every: number): boolean | null {
  if (!f.leaves) return null;
  const ways = f.leaves.filter(({ at }) => at.length);
  return ways.length > 0 && ways.every(({ at }) => { const run = longestRun(at, every); return run >= FEWEST_BUSES && run > at.length / 2; });
}

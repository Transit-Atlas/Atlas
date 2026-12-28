import { nearMissGrace } from '../../shared/rules/frequency';
import { PERIOD_KEYS, PERIOD_LABELS, PERIOD_MINUTES } from '../../shared/rules/periods';
import type { PeriodFigure } from '../../shared/mcpStore';
import { shownMeets } from './figures';

/** A number needs three buses, so two waits. */
const FEWEST_BUSES = 3;

/**
 * The most buses in one stretch that comes within `every`: no wait over it by more than a list allows, and as many buses as that takes, as the grades ask
 * (determineTier), so waits of 15 min are never "every 10" by the allowance alone.
 */
function longestRun(at: readonly number[], every: number): number {
  let best = 0, from = 0;
  at.forEach((t, i) => {
    if (i > 0 && t - at[i - 1] > every + nearMissGrace(every)) from = i;
    if (i - from + 1 >= Math.ceil((t - at[from]) / every)) best = Math.max(best, i - from + 1);
  });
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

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
  return !!f.leaves?.length && f.leaves.every(({ at }) => at.length >= FEWEST_BUSES && [part.start, ...at, part.end].every((t, i, all) => i === 0 || t - all[i - 1] <= every));
}

/**
 * CIV-7718: whether a list's route meets `every` for part of a part of the day, by its buses: some way, more than half of them run in one stretch within it
 * (Maryland's 30 on weekday evenings has only 4 of 8, so its "every 28 min" is no such stretch). Null where the list's own words are the route's, so they decide.
 */
export const partMeets = (f: Figure, every: number): boolean | null =>
  f.leaves ? f.leaves.some(({ at }) => { const run = longestRun(at, every); return run >= FEWEST_BUSES && run > at.length / 2; }) : null;

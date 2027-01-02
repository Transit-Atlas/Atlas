// CIV-7481: a timetable index's lists of [trip, position] pairs: the visits where nobody can board, where nobody can get off, and whose time Atlas worked out.
import type { TimetableIndex } from './timetable';

/** Each trip's positions in one of an index's lists of [trip, position] pairs, worked out once per list. */
const pairsMemo = new WeakMap<readonly number[], Map<number, Set<number>>>();
export function positionsOf(pairs: readonly number[] | undefined): Map<number, Set<number>> | null {
  if (!pairs?.length) return null;
  let m = pairsMemo.get(pairs);
  if (!m) {
    m = new Map();
    for (let k = 0; k < pairs.length; k += 2) (m.get(pairs[k]) ?? m.set(pairs[k], new Set()).get(pairs[k])!).add(pairs[k + 1]);
    pairsMemo.set(pairs, m);
  }
  return m;
}
/** #1654: each trip's no-pickup positions (Timetable.noPickup). */
export const noPickupOf = (index: Pick<TimetableIndex, 'noPickup'>) => positionsOf(index.noPickup);
const closedMemo = new WeakMap<object, readonly number[]>();
/** The visits where nobody can board or get off (a timing point on the way): no place to board or to arrive, whatever is overlooked. */
export function closedBothWays(index: TimetableIndex): readonly number[] {
  let out = closedMemo.get(index);
  if (!out) {
    const noDropOff = positionsOf(index.noDropOff), pairs = index.noPickup ?? [];
    out = noDropOff ? pairs.filter((_, i) => { const k = i - (i % 2); return !!noDropOff.get(pairs[k])?.has(pairs[k + 1]); }) : [];
    closedMemo.set(index, out);
  }
  return out;
}
/** The visits where nobody can board because the trip only starts there (a garage or a layover, TTC 71 at Mount Dennis Garage): nobody is aboard yet to be let off. */
export const startsNobodyBoards = (index: TimetableIndex): number[] => (index.noPickup ?? []).filter((_, i, pairs) => pairs[i - (i % 2) + 1] === 0);

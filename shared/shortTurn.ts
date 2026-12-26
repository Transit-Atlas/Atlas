import { SHORT_TURN_LEN_RATIO } from './rules/limits.js';

/**
 * CIV-6970: whether a line of these stops is a short turn of a longer one: fewer than SHORT_TURN_LEN_RATIO of its stops, every one of them
 * on it in the same order. A line with a stop of its own is a branch (London 13). The timetable and the route lists (CIV-7034) both ask this.
 */
export function isShortTurn<T>(part: readonly T[], whole: readonly T[]): boolean {
  if (part.length >= whole.length * SHORT_TURN_LEN_RATIO) return false;
  let k = 0;
  for (const stop of whole) if (stop === part[k]) k++;
  return k === part.length;
}

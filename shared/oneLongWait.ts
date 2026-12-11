import { LONG_WAIT_MIN_EXTRA_MINUTES, ROW_GAP_WORDS_RATIO } from './rules/frequency';

/**
 * CIV-4837 (Ryan, 2026-12-09, picked 1): "name one long wait when it's at least 1.5x the usual and at least 10 min longer".
 * The one test for the card's words ("every 11 min, with one 30 min gap"), the pipeline's one-gap reading and the MCP.
 */
export function isLongWait(gap: number, usual: number): boolean {
  return gap >= usual * ROW_GAP_WORDS_RATIO && gap - usual >= LONG_WAIT_MIN_EXTRA_MINUTES;
}

/** A period's one long wait: its usual wait and the gap, only when exactly one of its gaps is long. Null otherwise. */
export function oneLongWait(gaps: readonly number[], usual: number): { every: number; gap: number } | null {
  if (!(usual > 0)) return null;
  const long = gaps.filter(g => isLongWait(g, usual));
  return long.length === 1 ? { every: usual, gap: long[0] } : null;
}

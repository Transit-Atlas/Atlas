import { LONG_WAIT_MIN_EXTRA_MINUTES, ROW_GAP_WORDS_RATIO } from './rules/frequency';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';

/** CIV-4831: a card names up to two long waits; with three or more it names none. */
const MAX_LONG_WAITS_NAMED = 2;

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

/**
 * CIV-4831 (Ryan, 2026-12-10, picked 1): "A card names up to two long waits ('with two 35 min gaps', 'with gaps of 48 and 58
 * min'); with three or more it names none." The long waits among a period's three longest gaps (longest first), or null where
 * three or more are long, so the card names none.
 */
export function namedLongWaits(topGaps: readonly number[], usual: number): number[] | null {
  const long = topGaps.filter(g => g > 0 && isLongWait(g, usual));
  return long.length > MAX_LONG_WAITS_NAMED ? null : long;
}

/**
 * Whether a line showing `shown` takes a stretch's words for its two long waits ("every 15 min, with two 30 min gaps"): where it
 * already shows the usual wait (CIV-5037), and where it shows the longer of the two, up to an hour (CIV-6793: Akron 16 to Superior / Downtown,
 * weekday AM peak, buses at 6:25, 6:55 and 7:25, then every 15, read a bare "every 30 min"). Words only: the line's value, and so
 * its colour and the filter, stay.
 */
export function namesTwoLongWaits(two: { every: number; gaps: readonly number[] }, shown: number | null): boolean {
  const longest = Math.max(...two.gaps);
  return shown === two.every || (shown === longest && longest <= PERIOD_COVERAGE_MAX_HEADWAY);
}

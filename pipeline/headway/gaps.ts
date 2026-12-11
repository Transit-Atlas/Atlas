import { headwayGradeOn, TIER_MAXES } from '../../shared/rules/frequency.js';
import { medianOfSorted } from '../../shared/segmentStats.js';

/** Tier order for comparisons, best first (now in shared/rules/frequency.ts, CIV-5027). */
export { TIER_RANK } from '../../shared/rules/frequency.js';

/** A headway's tier on a given tier scale. */
export function headwayToTierOn(h: number, tiers: readonly number[]): string {
  const grade = headwayGradeOn(h, tiers);
  return grade == null ? 'infrequent' : String(grade);
}

/** A headway's tier on the one grading scale every mode uses (TIER_MAXES, CIV-1813). */
export function headwayToTier(h: number): string {
  return headwayToTierOn(h, TIER_MAXES);
}

/** True median of an already-sorted gap array: the middle value, or the average of the two
 * middle values for an even-length array (not the upper one -- see issue #280). */

// A gap at least this many times the median counts as a long gap for ALTERNATING_LONG_SHARE.
export const ALTERNATING_LONG_GAP_RATIO = 1.5;
// A gap over this many times the median is an outlier (a midday break, the daytime hole in a
// night route, the long half of a paired trip), not part of an alternation: it is left out of
// both the share and the mean.
export const ALTERNATING_MAX_GAP_RATIO = 5;
// When at least this share of the remaining gaps are long, the gaps alternate rather than one
// odd gap sitting in regular service (#772).
export const ALTERNATING_LONG_SHARE = 1 / 3;
// Alternating long gaps read as the wait only when this many times the short gaps: a 90-minute
// hole between 30s dominates the wait, a 12 between 6s does not (a rider sees the mean, 9).
export const ALTERNATING_HOLE_RATIO = 3;
/** CIV-3680: typicalOfGaps reads an alternation only from at least this many gaps; one or two gaps stay on their median. */
export const ALTERNATION_MIN_GAPS = 3;

/**
 * The typical wait for a list of gaps in time order: the median, unless short and long gaps
 * alternate. Long means 1.5x to 5x the median; a gap over 5x is an outlier and is left out. A run
 * of long gaps that touches either end of the list is a slower start or finish (sbmtd 12X midday:
 * 70, 70, then every 35), not alternation, so it does not count either. When the long gaps
 * inside the list make up at least a third of the remaining gaps, the median lands on the short
 * gap and halves the real wait: the long gaps' median is used when they take up most of the
 * time in one block or as holes 3x the short gaps, otherwise the mean of the remaining gaps
 * when larger (#772:
 * basin transit 1 Saturday midday 60, 120, 60 read 60; saint john 12 read 60 for a 60, 60,
 * 225, 255, 60 day). One odd gap in regular service (10, 10, 10, 10, 30) stays on its median,
 * and so does any list of one or two gaps. In a whole-day list (`wholeDay`), three gaps with one at
 * least 3x the median (70, 350, 70) also stay on the median: that is a break between runs of a
 * few-trip route, not an alternation (#834). A period window keeps the rule above: there the long
 * gap is a hole inside the period, and the median would hide it (rtd E line Sunday, paired trips
 * 6, 24, 6; dayton 43 midday 55, 200, 55).
 */
export function typicalOfGaps(gapsInTimeOrder: readonly number[], wholeDay = false): number {
  const sorted = [...gapsInTimeOrder].sort((a, b) => a - b);
  const median = medianOfSorted(sorted);
  if (sorted.length < ALTERNATION_MIN_GAPS || median <= 0) return median;
  const inRange = gapsInTimeOrder.filter(g => g <= median * ALTERNATING_MAX_GAP_RATIO);
  if (inRange.length < ALTERNATION_MIN_GAPS) return median;
  // Over a whole day, three gaps (four departures) cannot show an alternation, so a gap at least 3x
  // the median is a break between runs of service (centro 21950 70, 350, 70), not a wait riders see (#834).
  if (wholeDay && inRange.length === 3 && Math.max(...inRange) >= median * ALTERNATING_HOLE_RATIO) return median;
  const reading = alternationReading(inRange, median);
  if (reading != null) return reading;
  // #1515: paired trips whose median lands on a lone middle gap. LIRR Babylon midday at Seaford runs
  // 34, 18, 45, 15, 48, 14, 46, 12, 48, 12, 48: the 14:59 crosses into the PM peak at that stop, one
  // gap drops out, the median is the lone 34 and the 45-48 gaps are under 1.5x it, so the pairs read
  // 34 (at Wantagh, one stop away, the same trains read 48). When the median is itself long against
  // the lower half of the gaps (at least 1.5x their median), it sits between two groups of gaps:
  // the lower half's median is then the short gap the alternation is measured against. Only for
  // two clear groups: short gaps (under 1.5x the lower half's median) and holes (at least 3x it),
  // each a third of the gaps or more, with at most one gap between them; mixed spacings (a bus
  // every 15-25 with a 40 or two) keep the median.
  const lowerHalf = medianOfSorted(sorted.slice(0, Math.ceil(sorted.length / 2)));
  const shortCount = inRange.filter(g => g < lowerHalf * ALTERNATING_LONG_GAP_RATIO).length;
  const holeCount = inRange.filter(g => g >= lowerHalf * ALTERNATING_HOLE_RATIO).length;
  const twoGroups = shortCount >= inRange.length * ALTERNATING_LONG_SHARE && holeCount >= inRange.length * ALTERNATING_LONG_SHARE
    && inRange.length - shortCount - holeCount <= 1;
  if (lowerHalf > 0 && median >= lowerHalf * ALTERNATING_LONG_GAP_RATIO && twoGroups) {
    const paired = alternationReading(inRange, lowerHalf);
    if (paired != null) return Math.max(median, paired);
  }
  return median;
}

/**
 * The alternation reading of typicalOfGaps against `base` (the gaps' median, or #1515's lower-half
 * median): null when the gaps do not alternate (no inner long gaps making up a third of them).
 */
function alternationReading(inRange: readonly number[], base: number): number | null {
  const median = base;
  const isLong = inRange.map(g => g >= median * ALTERNATING_LONG_GAP_RATIO);
  let lead = 0;
  while (lead < isLong.length && isLong[lead]) lead++;
  let trail = 0;
  while (trail < isLong.length - lead && isLong[isLong.length - 1 - trail]) trail++;
  const innerLong = isLong.slice(lead, isLong.length - trail).filter(Boolean).length;
  if (innerLong < inRange.length * ALTERNATING_LONG_SHARE) return null;
  // When the long gaps take up most of the time, most riders wait a long gap: read the long
  // gaps' median. That holds for one block of long gaps (mata 42 Weekday at Frayser & Woodrow,
  // midday 30, 30, 60, 60, 60, 30, 30 reads 60, not 43) and for alternation with real holes,
  // long gaps at least 3x the short ones (30, 90 reads 90). Interleaved pairs such as ttc 100A
  // (6, 12, 6, 12) read the mean, 9: the wait a rider arriving at random sees. The long-gap
  // reading needs four gaps or more: on three, one long gap is most of the time on its own (a
  // 4-trip freedom-transit L-A shape, 120, 285, 115, would read 285). Otherwise the mean, when
  // larger than the median.
  const longGaps = inRange.filter((_, i) => isLong[i]).sort((a, b) => a - b);
  const shortGaps = inRange.filter((_, i) => !isLong[i]).sort((a, b) => a - b);
  const total = inRange.reduce((sum, g) => sum + g, 0);
  const longTime = longGaps.reduce((sum, g) => sum + g, 0);
  const firstLong = isLong.indexOf(true);
  const oneBlock = isLong.slice(firstLong, isLong.lastIndexOf(true) + 1).every(Boolean);
  const holes = shortGaps.length > 0
    && medianOfSorted(longGaps) >= medianOfSorted(shortGaps) * ALTERNATING_HOLE_RATIO;
  if (inRange.length >= 4 && longTime * 2 > total && (oneBlock || holes)) {
    return Math.max(median, medianOfSorted(longGaps));
  }
  return Math.max(median, total / inRange.length);
}


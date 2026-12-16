import { countText } from '../../../shared/numberText';
import FigureTile, { type SparkDay, type SparkPart } from '../ui/FigureTile';

export type { SparkDay, SparkPart };

/**
 * Compat adapter for BuildStatsPage until it migrates (another branch is changing it): SparkTile's old props become the
 * one FigureTile (its total as the figure, its total and latest-day words as the one line, its days as the sparkline).
 * New pages use FigureTile directly; this file draws nothing of its own.
 */
export default function SparkTile({ label, days, totalLabel, latestLabel, dayText, color, valueText = countText, parts, hint }: {
  label: string;
  days: readonly SparkDay[];
  /** "12 in 7 days": the total's words, given the total. */
  totalLabel?: (total: number) => string;
  /** "3 today": the latest day's words, given its figure. */
  latestLabel?: (latest: number) => string;
  /** A bar's hover and screen-reader words ("Dec 13: 3"). */
  dayText: (day: SparkDay) => string;
  /** CSS colour (a token). */
  color?: string;
  /** How the total is written (hours; compact tokens). */
  valueText?: (n: number) => string;
  /** CIV-5971: stacks each day's bar by these parts, with a legend under the dates. */
  parts?: readonly SparkPart[];
  /** What the figure counts, shown on hover, focus or tap of its name (FigureTile's hint). */
  hint?: string;
}) {
  const total = days.reduce((n, d) => n + d.value, 0);
  const latest = days.length ? days[days.length - 1].value : 0;
  const lines = [totalLabel?.(total), latestLabel?.(latest)].filter(Boolean).join(' · ');
  return (
    <FigureTile
      name={label}
      value={valueText(total)}
      note={lines || undefined}
      hint={hint}
      sparkline={{ days, dayText, color, parts }}
    />
  );
}

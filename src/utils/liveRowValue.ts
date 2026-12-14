import { headwayEvery, headwayExactAmount } from '../../shared/headwayText';
import { frequencyWithLowText } from '../../shared/frequencyDisplay';
import { liveLineText, scheduleLineText, type LiveRowGap } from '../../shared/liveWording';
import { LIVE_ROW_DOT_GAP } from '../../shared/rules/live';

/** A destination row's timetable figure, as the row would show it without live vehicles. */
export type RowSchedule = { headway?: number | null; trunkHeadway?: number | null; limited?: boolean; limitedLabel?: string; /** The row's own words ("every 10 min until 5:05 PM"). */ headwayLabel?: string };

/** The shared headway wording's lead word ("every "), taken from headwayEvery itself so it is never typed here. */
const EVERY_PREFIX = headwayEvery(1).slice(0, -headwayExactAmount(1).length);

/** The minutes the live line's dot is coloured by, on the map's frequency tiers: the typical (median) live gap (LIVE_ROW_DOT_GAP). */
export function liveDotMinutes(gap: LiveRowGap): number {
  return gap[LIVE_ROW_DOT_GAP];
}

/** "scheduled 10 min apart", "scheduled 6–12 min apart", "scheduled 10 min apart until 5:05 PM", or the row's own limited words where it has no regular figure. */
export function scheduleLine(s: RowSchedule): string | undefined {
  if (s.limited || s.headway == null) return s.limitedLabel;
  // The row's settled words stay whole ("until 5:05 PM", "from 4:37 PM", "with one 32 min gap"; CIV-3121, CIV-3135):
  // only the lead word changes, "every 10 min until 5:05 PM" -> "scheduled 10 min apart until 5:05 PM" (CIV-5469).
  if (s.headwayLabel?.startsWith(EVERY_PREFIX)) return scheduleLineText(s.headwayLabel.slice(EVERY_PREFIX.length));
  return scheduleLineText(frequencyWithLowText(s.headway, s.trunkHeadway, 'everyCompact'));
}

/**
 * The row props for a destination with live vehicles (CIV-3158, Ryan 2026-11-28): line 1 the destination with its vehicles
 * right-aligned (labelEnd, set by the caller); line 2 the live gaps, bold, with the dot; line 3 the timetable, normal weight.
 * One builder for the map's card, Studio and Live's own rows, so "every … · gaps …" never comes back on any of them.
 */
export function liveRowValueProps(gap: LiveRowGap, s: RowSchedule) {
  const dot = liveDotMinutes(gap);
  return {
    headway: dot,
    colorHeadway: dot,
    headwayLabel: liveLineText(gap),
    trunkHeadway: undefined,
    limited: false,
    valueBelow: true,
    valueNote: scheduleLine(s),
  };
}

/**
 * A row on Live with no live range to show (too few vehicles, or none measured): only the timetable line, in normal weight,
 * never a bold "● every N min" that reads as the live figure (CIV-3158 follow-up, Ryan's line order).
 */
export function scheduleOnlyProps(s: RowSchedule) {
  return { headway: undefined, trunkHeadway: undefined, limited: false, valueBelow: true, valueNote: scheduleLine(s) };
}

/**
 * A row on Live: the live and schedule lines when there is a live range, else the schedule line alone. `firstLine` (a shared
 * stretch, which has no vehicle count): its figure sits on line 1 at the right, as a destination row's does (CIV-3158 critic).
 */
export function liveOrScheduleProps(gap: LiveRowGap | null | undefined, s: RowSchedule, opts: { firstLine?: boolean } = {}) {
  const props = gap ? liveRowValueProps(gap, s) : scheduleOnlyProps(s);
  return opts.firstLine ? { ...props, valueBelow: false } : props;
}

/** Two readings of a row's live gaps match (the callers keep their state when nothing changed). */
export const sameLiveRowGap = (a: LiveRowGap | undefined, b: LiveRowGap): boolean => !!a && a.from === b.from && a.longest === b.longest && a.median === b.median;

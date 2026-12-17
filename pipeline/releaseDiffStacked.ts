/**
 * Release diff gate, CIV-6325: a feed that runs timetables on the same dates that normally replace each other counts service
 * twice, so its new output is held while the live map stands. Held only when that moves a figure the map shows: copies trip
 * for trip leave every frequency as it was, and are listed.
 */
import { DAY_TYPES, WEEKDAYS } from '../shared/rules/days.js';
import { longDate } from '../shared/dateText.js';
import { type GateLevel, ROUTE_SHIFT_MAX_LISTED } from './releaseDiffRules.js';
import type { ArtifactSummary } from './releaseDiffSummary.js';
import { dayIndex, dayNumber } from './service-days/days.js';
import type { StackedTimetables } from './stackedTimetables.js';

const dayTypeOf = (ymd: string): (typeof DAY_TYPES)[number] => {
  const d = dayIndex(dayNumber(ymd));
  return d < WEEKDAYS.length ? 'Weekday' : d === WEEKDAYS.length ? 'Saturday' : 'Sunday';
};

/** A line's shortest filter headway in each part of a day type, over its route ids (a new file can renumber them). */
function lineFigures(summary: ArtifactSummary, line: string, day: string): Map<string, number> {
  const out = new Map<string, number>();
  const ids = new Set(summary.lineRouteIds?.[line] ?? [line]);
  for (const [key, value] of Object.entries(summary.filterHeadways ?? {})) {
    const [d, period, ...rest] = key.split('|');
    if (d === day && ids.has(rest.join('|'))) out.set(period, Math.min(out.get(period) ?? Infinity, value));
  }
  return out;
}

/** The stacked lines that read more frequent than live on those days, or have a frequency live doesn't, in words. */
function movedLines(live: ArtifactSummary, next: ArtifactSummary, stack: StackedTimetables): string[] {
  const moved: string[] = [];
  for (const day of new Set(stack.dates.map(dayTypeOf))) {
    for (const line of stack.lines) {
      const before = lineFigures(live, line, day);
      const after = lineFigures(next, line, day);
      const faster = [...after].find(([period, value]) => before.has(period) && value < before.get(period)!);
      const name = day === 'Weekday' ? line : `${line} on ${day}`;
      if (faster) moved.push(`${name}, every ${before.get(faster[0])} to every ${faster[1]} min`);
      else if ([...after.keys()].some(period => !before.has(period))) moved.push(`${name}, ${before.size ? 'service in more of the day' : 'not running live'}`);
    }
  }
  return moved;
}

const inWords = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** The hold (red) or the note (yellow) for an output read from stacked timetables; null when there are none. `names`: the agency's own, its full one first. */
export function stackedHold(live: ArtifactSummary | null, next: ArtifactSummary, names: readonly string[] = []): { level: GateLevel; message: string } | null {
  const stacks = next.stackedTimetables ?? [];
  if (stacks.length === 0) return null;
  const moved = live ? [...new Set(stacks.flatMap(stack => movedLines(live, next, stack)))] : [];
  const what = stacks.map(stack => {
    const each = inWords(stack.timetables.map(t => `${t.id} with ${t.trips.toLocaleString('en-US')} trips`));
    return `${stack.timetables.length} timetables that normally replace each other (${each}) on ${inWords(stack.dates.map(d => longDate(d)!))}, up to ${stack.trips.toLocaleString('en-US')} trips a day in all`;
  }).join('; and ');
  const start = `${names[0] ? `${names[0]}'s` : 'the'} file runs ${what}, so service is counted twice`;
  if (moved.length === 0) return { level: 'yellow', message: `${start}; no figure reads more frequent than live` };
  const rest = moved.length - ROUTE_SHIFT_MAX_LISTED;
  return {
    level: 'red',
    message: `${start}. ${moved.length} line${moved.length === 1 ? '' : 's'} would read wrong (${moved.slice(0, ROUTE_SHIFT_MAX_LISTED).join('; ')}${rest > 0 ? `; and ${rest} more` : ''})`,
  };
}

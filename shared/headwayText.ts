/**
 * The one place headway wording is built. Every surface (route cards, lists, compare, charts,
 * filter labels, legend, export image, tooltips, aria labels) calls these instead of writing
 * "every N min" by hand, so the same frequency always reads the same way.
 *
 * The final set of formats (N is always minutes, never hours):
 *
 *   headwayEvery(10)          "every 10 min"             a stated or scheduled spacing
 *   headwayOrBetter(10)       "every 10 min or better"   a threshold in a sentence or screen-reader label
 *   headwayFilterLabel(10)    "≤10 min"                  the applied frequency limit, as the pickers show it
 *   headwayFilterCaption(10)  "≤10 min"                  the same limit in a caption away from its picker; no limit
 *                             reads "All frequencies" (the export image, Compare's map labels)
 *   headwayAbout(16)          "every 16 min"       a measured or typical (median) spacing
 *   headwayAboutRange(6, 12)  "every 6–12 min"     a spread of typical spacings
 *   headwayEveryRange(30, 60) "every 30–60 min"          a list cadence: shared stretch to each branch
 *                             ("30–60 min" compact, for narrow table cells)
 *   headwayTierLabel(10)      "≤10 min"                  a frequency band in a legend or key
 *   headwayTierNumber(10)     "≤10"                      the same, under a heading that names the unit
 *   headwayBandLabel(16, 30)  "16–30 min"                  the band between two tiers in a key
 *   headwayBandEvery(11, 15)  "every 11–15 min"            a fixed band in a sentence (agency page bands)
 *   headwayAmount(10)         "10 min"                   a bare spacing with no "every" (tables, chart cells)
 *   scheduledEveryText(10)    "Scheduled every 10 min"   Live's scheduled spacing under a measured figure (whole minutes)
 *   delayAmount(3)            "3 min"                    a delay or gap length that is not a headway
 *   runTimeAmount(42)         "42 min"                   a trip's run time, rounded to the whole minute
 *   runTimeRange(42, 48)      "42–48 min"                a spread of run times (Studio), rounded the same way
 *
 * Units: headways always read in minutes, never hours ("every 90 min", "every 120 min"), so a
 * column of values never mixes units. Above 60 minutes headwayAbout prints the exact minutes ("every 63
 * min") like every other value; it used to round to the nearest 30, which let a row read "every 60"
 * beside a filter that read 63 and hid it (Ryan, 2026-10-31, #1239).
 *
 * Whole numbers print as they are; other numbers print to one decimal ("7.5 min"). Missing or
 * non-finite values print "—" (headwayFilterLabel is the one exception: no limit is "All").
 * Nothing here changes a number except the one-decimal rounding, so the wording can change without the data changing.
 */

import { MISSING_VALUE } from './missingValue.ts';
import { RANGE_MAX_RATIO } from './rules/frequency.js';
import { roundTo } from './numberText.ts';
import { joinList } from './overflowText.ts';
import { MINUTES_PER_DAY } from './rules/periods.ts';
import { SERVICE_DAY_END_HOUR } from './serviceDay.ts';
import { timeRange } from './timeText.ts';

const MISSING = MISSING_VALUE;

const isUsable = (n: number | null | undefined): n is number => n != null && Number.isFinite(n);

/** Whole numbers as they are, anything else to one decimal. */
function num(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/** "10 min", "120 min": always minutes. */
function amount(minutes: number): string {
  return `${num(minutes)} min`;
}

/** "10 min", "15.5 min": a bare spacing with no "every", to the tenth of a minute, as headwayEvery prints it. */
export function headwayExactAmount(minutes: number | null | undefined): string {
  return isUsable(minutes) ? amount(minutes) : MISSING;
}

/** "10 min", "120 min": a bare spacing with no "every", rounded to the whole minute. */
export function headwayAmount(minutes: number | null | undefined): string {
  return isUsable(minutes) ? `${Math.round(minutes)} min` : MISSING;
}

/** "Scheduled every 10 min": Live's scheduled spacing under a measured figure, rounded to the whole minute as headwayAmount. */
export function scheduledEveryText(minutes: number | null | undefined): string {
  return `Scheduled every ${headwayAmount(minutes)}`;
}

/** "every 10 min": a stated or scheduled spacing. */
export function headwayEvery(minutes: number | null | undefined): string {
  return isUsable(minutes) ? `every ${amount(minutes)}` : MISSING;
}

/**
 * CIV-5334: a planner's typed target to the second: "every 7.5 min" where a tenth of a minute is exact, else minutes and
 * seconds ("every 7:20 min"), so 7:20 is never shown as 7.3.
 */
export function headwayEveryToSecond(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  return seconds % 6 === 0 ? headwayEvery(seconds / 60) : `every ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} min`;
}

/** "every 10 min or better": what a frequency filter or threshold means. */
export function headwayOrBetter(minutes: number | null | undefined): string {
  return isUsable(minutes) ? `every ${amount(minutes)} or better` : MISSING;
}

/**
 * The applied frequency limit's label, the same on every surface (pickers, Compare captions, the
 * export image): "≤10 min", or "All" when there is no limit (#1011). Screen-reader labels
 * that need a full phrase use headwayOrBetter instead.
 */
export function headwayFilterLabel(maxHeadway: number): string {
  if (maxHeadway === Infinity) return 'All';
  return headwayTierLabel(maxHeadway);
}

/**
 * CIV-4611 (Editorial, 2026-12-08, CIV-4304 rule; Ryan: "all what? all routes? all times?"): the applied limit in a
 * caption read away from the Frequency picker, the export image's subtitle and Compare's map labels. No limit reads
 * "All frequencies", not "All routes": Occasional routes can still be hidden.
 */
export function headwayFilterCaption(maxHeadway: number): string {
  return maxHeadway === Infinity ? 'All frequencies' : headwayFilterLabel(maxHeadway);
}

/** The number headwayAbout prints: the minutes to one decimal, above 60 too (#1239). */
export function headwayAboutMinutes(minutes: number): number {
  return Number(num(minutes));
}

/** "every 16 min", "every 63 min": a measured or typical spacing. */
export function headwayAbout(minutes: number | null | undefined): string {
  return headwayEvery(minutes);
}

/**
 * "every 10, 15, 20, 30 or 60": grades or targets named in prose (MCP tool text, planners copy, Studio's targets), never
 * one route's figure, which goes through frequencyText. `comma` keeps a plain comma list ("every 10, 15, 20, 30, 60");
 * one item reads "every 5" (CIV-3862).
 */
export function headwayEveryList(minutes: readonly number[], join: 'or' | 'comma' = 'or'): string {
  const items = minutes.map(String);
  return `every ${join === 'or' ? joinList(items, { conjunction: 'or' }) : items.join(', ')}`;
}

/** "every 30–60 min": a list cadence, combined on a shared stretch up to each branch's own. */
export function headwayEveryRange(low: number | null | undefined, high: number | null | undefined, compact = false): string {
  if (!isUsable(low) || !isUsable(high)) return MISSING;
  const prefix = compact ? '' : 'every ';
  // Ends that print the same read as one value, never "every 60–60 min" (CIV-1155, as headwayAboutRange).
  if (num(low) === num(high)) return `${prefix}${amount(low)}`;
  return `${prefix}${num(low)}–${num(high)} min`;
}

/**
 * Whether a low end reads as a range beside the value ("every 15–52 min"), or the value stands alone. One rule for every
 * range: the route list, route cards, History and agency pages (CIV-1143 rule B, Ryan 2026-10-30; the list too, CIV-1227,
 * 2026-11-02). Shown only when the low end is at least 5 min, the two are at least 5 min apart, and no more than 4 times apart
 * (RANGE_MAX_RATIO; TTC 102 PM: 7 against 30 reads "every 30 min"). A single branch's faster short turn counts too (TTC 94 Castle
 * Frank, #493). A list passes `maxRatio` Infinity where its slow line has its own number (CIV-2909, routeListRange.ts).
 */
export function headwayRangeShown(low: number | null | undefined, high: number | null | undefined, maxRatio: number = RANGE_MAX_RATIO): boolean {
  if (low == null || high == null) return false;
  if (low < 5 || low >= high) return false;
  if (high - low < 5) return false;
  if (high / low > maxRatio) return false;
  return true;
}

/** "every 6–12 min", "every 75–105 min": a spread of typical spacings. */
export function headwayAboutRange(low: number, high: number): string {
  if (low === high) return headwayAbout(low);
  if (!isUsable(low) || !isUsable(high)) return MISSING;
  const shown = [num(low), num(high)];
  // Ends that print the same read as one value, never "every 60–60 min" (CIV-1155).
  return shown[0] === shown[1] ? `every ${shown[0]} min` : `every ${shown[0]}–${shown[1]} min`;
}

/** "≤10 min": a frequency band in a legend or key. */
export function headwayTierLabel(maxMinutes: number): string {
  return isUsable(maxMinutes) ? `≤${num(maxMinutes)} min` : MISSING;
}

/** "≤10": a tier's limit without the unit, for a key whose heading says "in minutes" once (CIV-4077). */
export function headwayTierNumber(maxMinutes: number): string {
  return isUsable(maxMinutes) ? `≤${num(maxMinutes)}` : MISSING;
}

/** "16–30": the band between two tiers without the unit, for the same heading. */
export function headwayBandNumber(lowMinutes: number, highMinutes: number): string {
  return isUsable(lowMinutes) && isUsable(highMinutes) ? `${num(lowMinutes)}–${num(highMinutes)}` : MISSING;
}

/** "16–30 min": the band between two tiers. */
export function headwayBandLabel(lowMinutes: number, highMinutes: number): string {
  return isUsable(lowMinutes) && isUsable(highMinutes) ? `${num(lowMinutes)}–${num(highMinutes)} min` : MISSING;
}

/**
 * "every 11–15 min": a fixed frequency band in a sentence (the agency page's bands, an agency's own published band). Fixed
 * numbers, so no range decision: both ends always print (CIV-3751).
 */
export function headwayBandEvery(lowMinutes: number, highMinutes: number): string {
  const band = headwayBandLabel(lowMinutes, highMinutes);
  return band === MISSING ? MISSING : `every ${band}`;
}

/** "3 min": a delay, gap or other length of time that is not a headway. */
export function delayAmount(minutes: number | null | undefined): string {
  return headwayExactAmount(minutes);
}

/**
 * CIV-7643: a long wait named beside a frequency ("with one 18 min gap"), in whole minutes rounded up, as the pipeline rounds every wait it
 * saves. The gap itself is saved to two decimals, so an agency whose timetable has seconds read "one 17.2 min gap" (Duke C1, weekday evening).
 * Read at those two decimals first, so a whole number a hair over (17.0000001) stays 17.
 */
export const wholeGap = (minutes: number): number => Math.ceil(roundTo(minutes, 2));

/** "18 min": the length of a long wait in the timetable, in whole minutes rounded up. */
export function longGapAmount(minutes: number): string {
  return isUsable(minutes) ? amount(wholeGap(minutes)) : MISSING;
}

/** "42 min": how long a trip takes end to end (trip time, run time), rounded to the whole minute. */
export function runTimeAmount(minutes: number | null | undefined): string {
  return headwayAmount(minutes);
}

/**
 * "42–48 min": the spread of a route's trip times (Studio's trip time row), rounded to the whole minute as runTimeAmount;
 * one value where the ends round the same. A run time is not a frequency, so no range rule applies (CIV-3751).
 */
export function runTimeRange(lowMinutes: number | null | undefined, highMinutes: number | null | undefined): string {
  if (!isUsable(lowMinutes) || !isUsable(highMinutes)) return MISSING;
  const low = runTimeAmount(lowMinutes), high = runTimeAmount(highMinutes);
  return low === high ? low : `${Math.round(lowMinutes)}–${high}`;
}

/**
 * A period's service where it runs, for the route card's time-of-day rows (#934, D6; Ryan,
 * 2026-10-16). `from` and `until` are clock text already formatted for the app. The frequency comes
 * first, then its limit (Ryan, 2026-10-30, #962): "every 9 min from 7:17 AM", "every 10 min until
 * 5:40 PM", "every 10 min, with a 45 min gap", "every 15 min until 8:57 PM, then every 30 min" (CIV-1913),
 * "every 32 min, then every 17 from 4:37 PM" (CIV-3135).
 */
export function headwayPeriodShape(shape: { from?: string; until?: string; every: number; gap?: number; gaps?: readonly number[]; then?: number; thenGap?: number; before?: number }): string {
  if (shape.gaps != null && shape.gaps.length > 0) return withLongGaps(headwayEvery(shape.every), shape.gaps);
  if (shape.gap != null) return withOneGap(headwayEvery(shape.every), shape.gap);
  // CIV-3135 (Ryan, 2026-11-28, "1"): service that comes more often partway through names the slower part first, so a plain
  // "from" only ever means the first bus: "every 32 min, then every 17 from 4:37 PM".
  if (shape.before != null && shape.from != null && shape.until == null && isUsable(shape.before) && isUsable(shape.every)) {
    return `${headwayEvery(shape.before)}, then every ${num(shape.every)} from ${shape.from}`;
  }
  const text = [
    headwayEvery(shape.every),
    shape.from != null ? `from ${shape.from}` : null,
    shape.until != null ? `until ${shape.until}` : null,
  ].filter((part): part is string => part != null).join(' ');
  // CIV-1913: a period that slows down rather than ends names the slower part too.
  if (shape.then == null || shape.until == null) return text;
  // #1724: one long wait in the slower part is named as a gap, with D6's words.
  return shape.thenGap != null ? `${text}, then ${headwayEvery(shape.then)}, with one ${longGapAmount(shape.thenGap)} gap` : `${text}, then ${headwayEvery(shape.then)}`;
}

/** A clock time as clockTime writes it ("6 AM", "9:21 PM"). */
const CLOCK = '\\d{1,2}(?::\\d{2})? [AP]M';
/** An end time routes' directions reach apart (timeRange: "1:25–1:37 AM", "11:50 PM–12:05 AM"). */
const CLOCK_RANGE = `\\d{1,2}(?::\\d{2})?(?: [AP]M)?\u2060?–\u2060?${CLOCK}`;
const ONE_CLOCK = new RegExp(`^${CLOCK}$`);
const FIRST_BUS = new RegExp(`^At (${CLOCK}(?:(?:, ${CLOCK})* and ${CLOCK})?), then (.+)$`);
/** CIV-6272: four or more early buses are counted, not named ("5 trips from 9:04 AM–12:24 PM, then every 20 min from 12:57 PM"). */
const EARLY_TRIPS = new RegExp(`^(\\d+ trips from ${CLOCK_RANGE.replaceAll(' ', '[ \u00a0]')}), (then (.+))$`);
const SLOW_START = new RegExp(`^(every .+? min), then every (.+?)(?: min)? from (${CLOCK})(.*)$`);
const UNTIMED_THEN = /^(every [\d–]+ min, then every [\d–]+ min)(, with .+|)$/;
const SPACING = new RegExp(`^(every [\\d–]+ min)(?: from (${CLOCK}))?(?: until (${CLOCK_RANGE}|${CLOCK}))?(?:, then (every [\\d–]+ min))?(, with .+| (?!from |until )[^,]+)?$`);

/**
 * CIV-5967 (Ryan, 2026-12-15: "The MCP could reply with Starts at X Then every X minutes from X to X"): a part of the day's
 * words (headwayPeriodShape, periodEdgeText) with both ends named: "every 15 min" is "Every 15 min from 9 AM to 3 PM",
 * "At 6 AM, then every 15 min from 6:38 AM" is "At 6 AM, then every 15 min from 6:38 AM to 9 AM", and "every 30 min until
 * 9:21 PM, then every 60 min" is "Every 30 min from 7 PM to 9:21 PM, then every 60 min to 11 PM"; an end that is a range keeps "until" ("Every 8 min from 11 PM until 1:19–1:22 AM"). `start` and `end` are the part
 * of the day's own ends as clock text. `firstOfDay`: the one earlier bus is the direction's first of the day, so it reads
 * "Starts at". Words with no spacing ("Irregular", "2 trips from 8–11 PM") come back as they are.
 */
export function headwayScheduleLine(text: string, start: string, end: string, firstOfDay = false): string {
  const bus = FIRST_BUS.exec(text);
  const trips = EARLY_TRIPS.exec(text);
  const rest = bus ? bus[2] : trips ? trips[3] : text;
  const slow = SLOW_START.exec(rest);
  // A slower part with no time of its own ("every 25–35 min, then every 55 min", GO 41): one span for both, no time made up.
  const untimed = UNTIMED_THEN.exec(rest);
  const line = untimed
    ? `${untimed[1]}, from ${start} to ${end}${untimed[2]}`
    : slow
    ? `${slow[1]} from ${start}, then every ${slow[2]} min from ${slow[3]} to ${end}${slow[4]}`
    : rest.replace(SPACING, (_all, every: string, from?: string, until?: string, then?: string, tail?: string) =>
      `${every} from ${from ?? start} ${until != null && !ONE_CLOCK.test(until) ? 'until' : 'to'} ${until ?? end}${then ? `, then ${then} to ${end}` : ''}${tail ?? ''}`);
  if (line === rest) return text;
  if (trips) return `${trips[1]}, then ${line}`;
  return bus ? `${firstOfDay && ONE_CLOCK.test(bus[1]) ? 'Starts at' : 'At'} ${bus[1]}, then ${line}` : `${line[0].toUpperCase()}${line.slice(1)}`;
}

/** CIV-5967: the earlier bus, or buses (CIV-6272: "9:05 AM and 1:20 PM"), a part of the day's words name ("At 6 AM, then every 15 min from 6:38 AM" is "6 AM"), or null. */
export const firstBusNamed = (text: string): string | null => FIRST_BUS.exec(text)?.[1] ?? null;

/**
 * CIV-6957: a line's own regular spacing where its words open with what comes before it: "At 6:08 AM, then every 16 min from 6:39 AM"
 * is "every 16 min from 6:39 AM", and "every 24 min, then every 9 from 7:23 AM" is "every 9 min from 7:23 AM" with "every 24 min"
 * as its slower start. Words that open with the spacing itself come back as they are.
 */
export function regularPart(text: string): { regular: string; slowStart?: string } {
  const rest = FIRST_BUS.exec(text)?.[2] ?? EARLY_TRIPS.exec(text)?.[3] ?? text;
  const slow = SLOW_START.exec(rest);
  return slow ? { regular: `every ${slow[2]} min from ${slow[3]}${slow[4]}`, slowStart: slow[1] } : { regular: rest };
}

/** Minutes after midnight of a clock time as clockTime writes it ("12:54 AM" is 54). */
const clockMinutes = (clock: string): number => {
  const [, h, m, half] = /^(\d+)(?::(\d+))? ([AP])M$/.exec(clock)!;
  return (Number(h) % 12 + (half === 'P' ? 12 : 0)) * 60 + Number(m ?? 0);
};

/** CIV-6957: the longest wait among the early buses a line's words name, up to its regular service ("At 3:22 PM, then every 30 min from 5:14 PM" is 112); 0 where they name none. */
export function namedEarlyWait(text: string): number {
  const named = FIRST_BUS.exec(text)?.[1] ?? EARLY_TRIPS.exec(text)?.[1];
  const { regular, slowStart } = regularPart(text);
  const from = named && slowStart == null ? SPACING.exec(regular)?.[2] : undefined;
  if (!named || !from) return 0;
  const times = [...(named.match(new RegExp(CLOCK, 'g')) ?? []).slice(FIRST_BUS.test(text) ? 0 : -1), from].map(clockMinutes);
  return Math.max(...times.slice(1).map((t, i) => (t - times[i] + MINUTES_PER_DAY) % MINUTES_PER_DAY));
}

/**
 * CIV-1772: a period's text split into its frequency and the note after it, so a table can put the note on a second
 * line: "every 20 min, with one 37 min gap" is "every 20 min" and "one 37 min gap" (CIV-1787, Ryan: the note drops its
 * "with"; the one-line text keeps it); "every 30 min from 7:05 AM" is
 * "every 30 min" and "from 7:05 AM". Text with no note ("every 20 min", "20–30 min", "Irregular") has none. The inverse
 * of headwayPeriodShape, which writes the text the agency summaries store.
 */
export function periodShapeParts(text: string): { main: string; note: string | null } {
  const trips = EARLY_TRIPS.exec(text);
  if (trips) return { main: trips[1], note: trips[2] };
  // CIV-3135: "every 32 min, then every 17 from 4:37 PM" is "every 32 min" and "then every 17 from 4:37 PM".
  const m = /^(.*?)(?:, with (.*)|, (then .*)| ((?:from|until) .*))$/.exec(text);
  return m ? { main: m[1], note: m[2] ?? m[3] ?? m[4] } : { main: text, note: null };
}

/** D6's one-gap note after a frequency ("every 26–45 min" -> "every 26–45 min, with one 45 min gap"; #1856, a list range keeps it). */
export function withOneGap(text: string, gap: number): string {
  return `${text}, with one ${longGapAmount(gap)} gap`;
}

/**
 * CIV-4831 (Ryan, 2026-12-10, picked 1): up to two long waits after a frequency: one is D6's "with one 40 min gap", two the
 * same "with two 35 min gaps", two different "with gaps of 48 and 58 min" (shorter first). Three or more are never named.
 */
export function withLongGaps(text: string, gaps: readonly number[]): string {
  if (gaps.length === 1) return withOneGap(text, gaps[0]);
  const [a, b] = gaps.map(wholeGap).sort((x, y) => x - y);
  return a === b ? `${text}, with two ${longGapAmount(a)} gaps` : `${text}, with gaps of ${a} and ${longGapAmount(b)}`;
}

/** #1856: the one gap D6's words name ("every 30 min, with one 59 min gap" -> 59), the inverse of headwayPeriodShape's gap form; null otherwise. */
export function periodShapeGap(text: string): number | null {
  const m = /^every [^,]+, with one ([\d.]+) min gap$/.exec(text);
  return m ? Number(m[1]) : null;
}

/**
 * CIV-5689 (Ryan, 2026-12-14, picked 1): rows at one spacing that stop at different times ("every 8 min until 1:22 AM" and
 * "every 8 min until 1:19 AM", TTC 505 Saturday Late) read as one range of end times: "every 8 min until 1:19–1:22 AM".
 * Only plain "every N min until <time>" words with one N qualify; anything else (a "from", a "then", a gap, two spacings)
 * returns undefined. Times before the service day's end hour are the night after (1:19 AM sorts after 11:58 PM).
 */
export function untilRangeShape(texts: readonly string[]): string | undefined {
  const read = texts.map(t => /^every ([\d.]+) min until (\d{1,2})(?::(\d{2}))? (AM|PM)$/.exec(t));
  if (read.length < 2 || read.some(m => m == null) || new Set(read.map(m => m![1])).size !== 1) return undefined;
  const minutes = read.map(m => {
    const h12 = Number(m![2]) % 12, h = m![4] === 'PM' ? h12 + 12 : h12;
    const at = h * 60 + Number(m![3] ?? 0);
    return h < SERVICE_DAY_END_HOUR ? at + MINUTES_PER_DAY : at;
  });
  const first = Math.min(...minutes), last = Math.max(...minutes);
  return first === last ? undefined : `${headwayEvery(Number(read[0]![1]))} until ${timeRange(first, last)}`;
}

export function capitalizeFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** #934 / D6: card words that say when a row's service starts or stops ("every 21 min until 12:10 AM", "… from 7:12 AM"). */
export const saysStartOrStop = (words: string): boolean => /\b(from|until)\b/.test(words);

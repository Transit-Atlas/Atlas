/**
 * CIV-7566 (Strategy, 2026-12-25, under Ryan's December 11 pick on CIV-4883: one evenness test everywhere): at each stop, whether the buses behind a
 * stop card line come evenly. A line's number is a middle wait, which says nothing about the others (Hamilton 41 at 3252, weekday 6–9 AM: "every 13"
 * with waits up to 23). Kept only where the shared test (pooledListIsEven) fails for the fastest number the line could show. It goes in the stop-times
 * file (shared/unevenStops.ts), so no map value, filter, route card or list can read it.
 */
import { PERIOD_MINUTES as PERIODS, type PeriodKey } from '../shared/config.js';
import { averageGap, collapseBunched, gapFitsMean, gapFitsValue, rangeLowEnd } from '../shared/combinedService.js';
import { LONE_PAIR_MAX_MINUTES, MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from '../shared/rules/frequency.js';
import { MINUTES_PER_DAY } from '../shared/rules/periods.js';
import { frequencyShown } from '../shared/frequencyDisplay.js';
import type { UnevenFill, UnevenStop } from '../shared/unevenStops.js';
import { departuresInWindow, exactMedianHeadwayInWindow, forCrossMidnightWindow } from './headway/windows.js';
import { pooledReadingInWindow } from './stopPools.js';
import type { TripVisit } from './tripSets.js';

type PeriodNumbers = Partial<Record<PeriodKey, number | null>> | undefined;

/**
 * The slowest number still too fast for buses that come in pairs: from there up, a line keeps its number, since that is the wait a person sees (Brampton
 * 31 and 31A leave a minute apart, then nothing for an hour: "every 64 min", not "11 trips"). Strategy, 2026-12-25; for this check only, as two buses in
 * different minutes stay two trips everywhere else (CIV-5146). Undefined where the pairs taken as one don't come evenly either.
 */
function upToWithPairs(departures: readonly number[]): number | undefined {
  const pairs: number[] = [];
  for (const minute of departures) if (pairs.length === 0 || minute - pairs[pairs.length - 1] > LONE_PAIR_MAX_MINUTES) pairs.push(minute);
  if (pairs.length === departures.length || pairs.length < MIN_SCHEDULE_DEPARTURES) return undefined;
  const longest = Math.max(...pairs.slice(1).map((minute, i) => minute - pairs[i]));
  // A number no more than a minute under the longest wait: it can't promise more than comes.
  return gapFitsMean(longest, averageGap(pairs)) ? Math.ceil(longest) - 2 : undefined;
}

/** The longest wait between these departures, in order; 0 with fewer than two. */
const longestWait = (t: readonly number[]) => Math.max(0, ...t.slice(1).map((minute, i) => minute - t[i]));

/** The slowest number these departures fail the test for, 0 where they pass for every number; undefined where their waits are uneven whatever the number. */
function slowestFailing(t: readonly number[], exact: number | null | undefined): number | undefined {
  const longest = longestWait(t);
  if (!gapFitsMean(longest, averageGap(t))) return undefined;
  let upTo = 0;
  // A line's own number is tested unrounded, as the pooled reading's is (CIV-3057): 12.5 shows as 13, and a 20.5-minute wait is too long for 12.5 only.
  for (let n = 1; n <= longest; n++) if (!gapFitsValue(longest, n, exact != null && Math.round(exact) === n ? exact : n)) upTo = n;
  return upTo;
}

/** With more signs than this going to one last stop, only all of them together are tested: each choice doubles the work, and the line's range stays where the card finds another. */
const MAX_SIGNS_TESTED_APART = 4;

/** Which choices of the other signs' buses, added to the line's own, pass the test (UnevenFill); undefined where none does. */
function filledBy(every: readonly number[], otherSigns: ReadonlyMap<string, readonly number[]>, start: number, end: number, exact: number | null | undefined, longest: number): UnevenFill | undefined {
  const signs = [...otherSigns].filter(([, minutes]) => departuresInWindow([...minutes].sort((a, b) => a - b), start, end, false).length > 0), everySign = 2 ** signs.length - 1;
  const passes: UnevenFill['passes'] = [];
  for (let choice = signs.length > MAX_SIGNS_TESTED_APART ? everySign : 1; choice <= everySign; choice++) {
    const buses = [...every, ...signs.flatMap(([, minutes], i) => (Math.floor(choice / 2 ** i) % 2 === 1 ? minutes : []))].sort((a, b) => a - b);
    const all = collapseBunched(departuresInWindow(buses, start, end, false)), upTo = all.length < MIN_SCHEDULE_DEPARTURES ? undefined : slowestFailing(all, exact);
    // A number at or past the line's own longest wait needs no help.
    if (upTo != null && upTo < longest) passes.push([choice, upTo]);
  }
  return passes.length > 0 ? { signs: signs.map(([sign]) => sign), passes } : undefined;
}

/** From midnight to 2 AM on the date itself: the end of the night before. */
const isEarly = (minute: number) => minute < PERIODS.late.end - MINUTES_PER_DAY;

/** A day's buses with the ones after midnight that follow its evening in place of its own early ones; null where it has early ones and what follows isn't known. */
export function nightBuses(day: readonly number[], afterMidnight: readonly number[]): number[] | null {
  if (afterMidnight.length === 0) return day.some(isEarly) ? null : [...day];
  return [...new Set([...day.filter(m => !isEarly(m)), ...afterMidnight])].sort((a, b) => a - b);
}

/** Whether some of these buses aren't in the row's saved list, by clock minute. */
const leavesSomeOut = (saved: readonly number[], listed: readonly number[]) => { const held = new Set(saved.map(m => m % MINUTES_PER_DAY)); return listed.some(m => !held.has(m % MINUTES_PER_DAY)); };

/**
 * The parts of the day (6 AM to 2 AM) where these departures fail the test, for the fastest of `numbers`. `everyBus`: all the buses the line stands for,
 * where its own list can miss some (createSameSignDepartures). Where those pass for a number, the line keeps it (Strategy, 2026-12-26). They count only
 * where they hold each of its own buses: without one, they are another weekday's timetable (CTA 60 at 18123, after midnight: 12:42 on one, 12:43 on the other).
 * Where the saved row leaves out some of the sign's buses, evenness and both ends of the range are read from all of them, and a list that lacks one of the row's
 * own leaves today's number (Strategy, 2026-12-30: the Red Line to Alewife at Andrew, Saturday after 11 PM, holds 12 of 20 trains, whose 30-minute wait the others fill).
 * Else a range's top is never under the longest wait among those and `everyBus`. Late, a date's own buses from midnight to 2 AM are the night before's, so both ends
 * are read from the evening's buses and `afterMidnight`, those that follow it (nextMorningVisits): CTA 8 at 5757, Saturday, waits 21 minutes at most, not the 29 from
 * 11:53 PM to Friday night's 12:22. Where that morning isn't known, or the night comes evenly, the line keeps its number; no line gains a range by it (NJ Transit 139 at 27427).
 */
export function unevenPeriods(departures: readonly number[], numbers: readonly PeriodNumbers[], everyBus: readonly number[] = [], endingHere: readonly number[] = [], otherSigns: ReadonlyMap<string, readonly number[]> = new Map(), afterMidnight: readonly number[] = [], othersAfterMidnight: ReadonlyMap<string, readonly number[]> = new Map()): Partial<Record<PeriodKey, UnevenStop>> {
  const read = periodMarks(departures, numbers, everyBus, endingHere, otherSigns);
  if (!read.late) return read;
  const { late: _late, ...out } = read, known = new Set([...everyBus, ...endingHere]), evening = [...departures, ...everyBus].filter(m => m >= PERIODS.late.start);
  const own = evening.every(m => known.has(m)) ? nightBuses(departures, afterMidnight) : null;
  if (!own || afterMidnight.length === 0) return departures.some(isEarly) ? out : read;
  const others = new Map([...new Set([...otherSigns.keys(), ...othersAfterMidnight.keys()])].map(sign => [sign, [...(otherSigns.get(sign) ?? []).filter(m => !isEarly(m)), ...(othersAfterMidnight.get(sign) ?? [])]]));
  const night = periodMarks(own, numbers, nightBuses(everyBus, afterMidnight) ?? [], endingHere.filter(m => !isEarly(m)), others).late;
  return night ? { ...out, late: night } : out;
}

/** `unevenPeriods` on one day's lists as they are, its early buses read as its late ones. */
function periodMarks(departures: readonly number[], numbers: readonly PeriodNumbers[], everyBus: readonly number[], endingHere: readonly number[], otherSigns: ReadonlyMap<string, readonly number[]>): Partial<Record<PeriodKey, UnevenStop>> {
  const out: Partial<Record<PeriodKey, UnevenStop>> = {};
  const sorted = [...departures].sort((a, b) => a - b), every = [...everyBus].sort((a, b) => a - b), onDay = new Set([...every, ...endingHere]);
  for (const pk of Object.keys(PERIODS) as PeriodKey[]) {
    if (pk === 'overnight') continue;
    const { start, end } = PERIODS[pk];
    const saved = collapseBunched(departuresInWindow(sorted, start, end, false)), listed = collapseBunched(departuresInWindow(every, start, end, false));
    const sameDay = saved.every(m => onDay.has(m) || onDay.has(m - MINUTES_PER_DAY) || onDay.has(m + MINUTES_PER_DAY)), partial = leavesSomeOut(saved, listed);
    if (partial && !sameDay) continue;
    const t = partial ? listed : saved;
    if (t.length < MIN_SCHEDULE_DEPARTURES) continue;
    const waits = t.slice(1).map((minute, i) => minute - t[i]), longest = Math.max(...waits);
    const read = pooledReadingInWindow(t, start, end), typical = read.typical ?? read.value;
    const shown = numbers.map(n => n?.[pk]).filter((n): n is number => typeof n === 'number');
    if (typical == null) continue;
    const fastest = Math.min(typical, ...shown), exact = exactMedianHeadwayInWindow(forCrossMidnightWindow([...(partial ? every : departures)], end), start, end, MIN_SCHEDULE_DEPARTURES, true);
    const all = sameDay ? listed : [];
    // A line keeps its number where any of these lets it: its own buses, those a minute apart taken as one, or every bus it stands for.
    const limits = [slowestFailing(t, exact), upToWithPairs(t), all.length < MIN_SCHEDULE_DEPARTURES ? undefined : slowestFailing(all, exact)].filter(n => n != null);
    const upTo = limits.length > 0 ? Math.min(...limits) : undefined;
    if (upTo != null && upTo < fastest) continue;
    const fill = sameDay ? filledBy(every, otherSigns, start, end, exact, longest) : undefined;
    // With the row's own buses kept in: at a station the line's list can hold fewer (CTA 85 at 41280).
    const longestWith = (more: readonly number[]) => longestWait(collapseBunched(departuresInWindow([...sorted, ...more].sort((a, b) => a - b), start, end, false)));
    const top = Math.max(longest, sameDay ? longestWith(every) : 0);
    out[pk] = { low: t.length < MIN_CARD_ROW_DEPARTURES ? 0 : Math.round(rangeLowEnd(typical, waits)), longest: Math.round(top), ...(upTo != null ? { upTo } : {}), ...(fill ? { fill } : {}) };
  }
  return out;
}

/**
 * The parts of the day where a destination's range starts below each wait between the line's own buses, and its longest wait isn't the longest among `going`, every
 * bus to the last stops those go to: its two ends stand for different buses, so the line keeps its number (Strategy, 2026-12-31). CDTA 85 via 5th Ave at 00358,
 * weekday 6–9 AM, has two last stops, and the list behind "every 38–63" left out the buses to one of them: none waits over 42. London 01 to Kipps Lane keeps
 * "every 19–32", both ends read from the 1A and the 1B.
 */
export function endsReadApart(marks: Partial<Record<PeriodKey, UnevenStop>>, numbers: PeriodNumbers, own: readonly number[], going: readonly number[]): PeriodKey[] {
  return (Object.entries(marks) as [PeriodKey, UnevenStop][]).filter(([pk, { low, longest }]) => {
    const inPeriod = (minutes: readonly number[]) => departuresInWindow([...minutes].sort((a, b) => a - b), PERIODS[pk].start, PERIODS[pk].end, false);
    const t = inPeriod(own), shortest = Math.min(...t.slice(1).map((minute, i) => minute - t[i]));
    return low > 0 && t.length > 1 && Math.max(low, Math.round(numbers?.[pk] ?? 0)) < Math.floor(shortest) && Math.abs(longestWait(collapseBunched(inPeriod(going))) - longest) > 1;
  }).map(([pk]) => pk);
}

/**
 * The parts of the day where the longest wait is one of the line's own buses coming round again: the day's departures count each trip once at a stop, so a loop's
 * second call is missing (GPTC's R-BMX at stop 3, weekday 6–9 AM: "every 30–75" with a bus at 6:50, its second time past). The line keeps its number.
 */
export function longestWaitFilled(marks: Partial<Record<PeriodKey, UnevenStop>>, buses: readonly number[], secondCalls: readonly number[]): PeriodKey[] {
  return (Object.entries(marks) as [PeriodKey, UnevenStop][]).filter(([pk, { longest }]) => {
    const inPeriod = (minutes: readonly number[]) => departuresInWindow([...minutes].sort((a, b) => a - b), PERIODS[pk].start, PERIODS[pk].end, false);
    const again = secondCalls.filter(m => pk !== 'late' || !isEarly(m));
    return inPeriod(again).length > 0 && longestWait(inPeriod([...buses, ...again])) < longest - 1;
  }).map(([pk]) => pk);
}

/**
 * The marks with the hours the line's own buses leave this stop, on each part of the day where the card may give their trips: no range can be shown. The row's
 * hours are read at another stop, so NJ Transit's light rail to Branch Brook Park at 6900, weekday midday, said "4 trips from 9–10 AM" with a train at 2:59 PM.
 */
export function withLeavingHours(marks: Partial<Record<PeriodKey, UnevenStop>>, own: readonly number[], everyBus: readonly number[] = []): Partial<Record<PeriodKey, UnevenStop>> {
  const sorted = [...own].sort((a, b) => a - b), every = [...everyBus].sort((a, b) => a - b);
  return Object.fromEntries((Object.entries(marks) as [PeriodKey, UnevenStop][]).map(([pk, mark]) => {
    if (mark.low > 0 && frequencyShown(mark.low, mark.longest)?.top != null) return [pk, mark];
    const saved = departuresInWindow(sorted, PERIODS[pk].start, PERIODS[pk].end, false), listed = departuresInWindow(every, PERIODS[pk].start, PERIODS[pk].end, false);
    const leaving = leavesSomeOut(saved, listed) ? listed : saved, held = new Set(leaving.map(minute => minute % MINUTES_PER_DAY)), hours = [...new Set(leaving.map(minute => Math.floor((minute < PERIODS[pk].start ? minute + MINUTES_PER_DAY : minute) / 60)))];
    return [pk, hours.length > 0 ? { ...mark, hours, buses: Math.max(leaving.length, every.filter(minute => held.has(minute % MINUTES_PER_DAY)).length) } : mark];
  }));
}

/** What createSameSignDepartures gives for a line at a stop. */
export type SameSignBuses = [every: number[], endingHere: number[], otherSigns: Map<string, number[]>, afterMidnight: number[], anySignAfterMidnight: number[], othersAfterMidnight: Map<string, number[]>, secondCalls: number[]];
export type Visits = ReadonlyMap<string, ReadonlyMap<string, ReadonlyArray<TripVisit & { seq: number }>>>;

/**
 * Every bus a stop card line stands for: those with its sign that go where its own go and leave from the stop. A row's own list can miss some: a train line's
 * reads one starting point (CTA Brown Line to Kimball at 41440), a weekday one the sign's own day (MBTA 33), an absorbed stop's its patterns. Two rows with
 * one sign are one line, so none of these is counted in another. From the visits the day's departures are read from; a trip counts once per station,
 * by the call the row counts (a Brown Line train calls at 41440 both ways). The second list is the sign's buses that only arrive: they are the same day's, not waits.
 * The third is the buses under other signs that leave this stop for the same last stop, by sign (UnevenFill). The fourth is the line's buses after midnight
 * that follow the day's evening, from `nextMorning` (nextMorningVisits); the fifth is those under any sign to the same last stop, for a line that shows its
 * destination's number; the sixth is the other signs' by sign. The seventh is when one of the
 * line's buses leaves this same stop again on its trip, which the day's departures leave out (longestWaitFilled).
 */
export function createSameSignDepartures(visitsByGroup: Visits, signOf: (tripKey: string) => string | null | undefined, stations: () => ReadonlyMap<string, string>, nextMorning: () => Visits = () => new Map()) {
  type Leaving = { minutes: number; end: string; leaves: boolean; again: boolean; /** The same stop, not only its station. */ sameStop: boolean };
  type ByStop = Map<string, Map<string, Leaving[]>>;
  const indexOf = (groups: Map<string, ByStop>, visitsOf: () => Visits) => (group: string): ByStop => {
    const made = groups.get(group);
    if (made) return made;
    const at = new Map<string, Map<string, Leaving[]>>(), stationOf = stations();
    for (const [tripKey, visits] of visitsOf().get(group) ?? []) {
      const sign = signOf(tripKey), ordered = [...visits].sort((a, b) => a.seq - b.seq), last = ordered.at(-1), seen = new Set<string>(), called = new Set<string>();
      if (!sign || !last) continue;
      const end = stationOf.get(last.stopId) ?? last.stopId;
      for (const visit of ordered) {
        for (const stop of new Set([visit.stopId, stationOf.get(visit.stopId) ?? visit.stopId])) {
          if (visit.counted === false) continue;
          const bus = { minutes: visit.minutes, end, leaves: visit.final !== true && !visit.noPickup, again: seen.has(stop), sameStop: called.has(visit.stopId) };
          seen.add(stop);
          const signsHere = at.get(stop) ?? at.set(stop, new Map()).get(stop)!, list = signsHere.get(sign);
          if (list) list.push(bus); else signsHere.set(sign, [bus]);
        }
        called.add(visit.stopId);
      }
    }
    groups.set(group, at);
    return at;
  };
  const index = indexOf(new Map(), () => visitsByGroup), morning = indexOf(new Map(), nextMorning);
  return (group: string, sign: string | null | undefined, stopId: string, own: readonly number[]): SameSignBuses => {
    // One sign in two capitalizations is one sign (Dayton 01's "DREXEL" and "Drexel" at stop 1, Sunday midday: 56 minutes at most, not 74; CIV-7966 joins the lines).
    const isOwn = (other: string) => other === sign || (sign != null && other.toLowerCase() === sign.toLowerCase());
    const mine = new Set(own), here = index(group).get(stopId), calls = [...(here ?? [])].filter(([other]) => isOwn(other)).flatMap(([, buses]) => buses).filter(bus => !bus.again || mine.has(bus.minutes));
    const leaving = calls.filter(bus => bus.leaves), ends = new Set(leaving.filter(bus => mine.has(bus.minutes)).map(bus => bus.end));
    const otherSigns = new Map<string, number[]>();
    for (const [other, buses] of here ?? []) {
      const going = isOwn(other) ? [] : buses.filter(bus => bus.leaves && !bus.again && ends.has(bus.end)).map(bus => bus.minutes);
      if (going.length > 0) otherSigns.set(other, going);
    }
    const afterMidnight = new Map([...(morning(group).get(stopId) ?? [])].map(([other, buses]) => [other, buses.filter(bus => bus.leaves && !bus.again && ends.has(bus.end)).map(bus => bus.minutes)]));
    return [leaving.filter(bus => ends.has(bus.end)).map(bus => bus.minutes), calls.filter(bus => !bus.leaves).map(bus => bus.minutes), otherSigns,
      [...afterMidnight].filter(([other]) => isOwn(other)).flatMap(([, buses]) => buses), [...afterMidnight.values()].flat(), new Map([...afterMidnight].filter(([other, buses]) => !isOwn(other) && buses.length > 0)),
      [...(here ?? [])].filter(([other]) => isOwn(other)).flatMap(([, buses]) => buses.filter(bus => bus.sameStop && bus.leaves && !mine.has(bus.minutes)).map(bus => bus.minutes))];
  };
}

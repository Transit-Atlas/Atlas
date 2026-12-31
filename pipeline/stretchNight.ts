/**
 * Night stretches (CIV-4125, split out of tripSets.ts under CIV-4107): which stretches and directions run at
 * night (2:00-5:00) and the night verdict and value read from them. Moved verbatim; no rule changed.
 */
import { MINUTES_PER_DAY, PERIOD_MINUTES, asNextNight } from '../shared/config.js';
import { NIGHT_MIDPOINT_MIN, STRETCH_NIGHT_END_MIN, STRETCH_NIGHT_START_MIN } from '../shared/rules/periods.js';
import { OVERNIGHT_NIGHT_GRADE } from '../shared/nightService.js';
import { clockTimes } from './headway-utils.js';
import type { DirectionStretches, DirectionTrip, NextMorning, NightHandover, Stretch } from './tripSets.js';

/**
 * CIV-1198 (Ryan, 2026-10-30): the longest wait a stretch that runs at night may have before its first
 * 2:00-5:00 departure and after its last. Night networks start when day service and the subway stop,
 * and that hand-over falls inside the window (TTC 304 King from 2:32, while the 504 runs to about 3:10).
 */
export const NIGHT_EDGE_MAX_WAIT_MIN = 60;

/**
 * Night (D7: 26:00-29:00), every gap between departures at most maxGap. A stretch that runs at night
 * (D3: departures on both sides of 3:30) may wait up to NIGHT_EDGE_MAX_WAIT_MIN before its first
 * departure and after its last (CIV-1198: TTC 300's Danforth Rd branch runs every 15 from its first
 * bus at 2:39). Any other stretch keeps both edges at the grade (at most the hour), so day service
 * starting at 4:30 never passes. null: no departure in the window.
 */
export function stretchNight(s: Stretch, maxGap: number): boolean | null {
  return nightServicePasses(s.times, s.nightTimes, maxGap, s.handover, s.nextDays);
}

/**
 * CIV-1384: each night that starts on this service day, as `nightTimes` lists it: this day's own departures with
 * each following morning's, moved 24 hours (the next day's 2:19 is 26:19 after this evening). 'own' is the day's
 * own #297 reading. Without `nextDays`, the day's own reading stands in, as before.
 */
export function nightsStartingOn(times: readonly number[], nightTimes: readonly number[], nextDays?: ReadonlyArray<NextMorning>): (readonly number[])[] {
  if (!nextDays || nextDays.length === 0) return [nightTimes];
  return nextDays.map(next => (next === 'own' ? nightTimes : [...times, ...asNextNight(next.times)]));
}

/** D3 on the nights that start on the stretch's service day (CIV-1384): any of them has departures on both sides of 3:30. */
export function stretchRunsAtNight(s: Pick<Stretch, 'times' | 'nightTimes' | 'nextDays'>): boolean {
  return nightsStartingOn(s.times, s.nightTimes, s.nextDays).some(runsAcrossNightMidpoint);
}

/**
 * CIV-1331: the one night decider, for stretches (stretchNight) and for rows without stretch data
 * (process-core hasNightServiceAtShapeEndpoints), so both paths read the same rules. `times` are the
 * day's departures at the stop, `nightTimes` the same with the #297 overnight shift
 * (nightServiceDepartureTimes: every time before 24:00 also appears 24 hours later). The rules:
 * - every gap between departures in 2:00-5:00 at most maxGap (30, 60 or 90; the Overnight view counts up to 60 and the
 *   Night Service page alone offers 90, CIV-1329 2026-11-04);
 * - the edges are real gaps (CIV-1331 final review), at most the grade and never under an hour (NIGHT_EDGE_MAX_WAIT_MIN):
 *   day service measures from its previous bus to its first in the window and from its last in the window to its next
 *   bus, so a first trip at 2:58 after a last bus at 0:34 (144 minutes with nobody served) fails, as does a last bus
 *   at 4:00 with nothing until 6:30. With no bus before (or after), the window's edge stands in;
 * - #1322: a night-only stretch (nightOnlyStretch) has no service before its first night bus, so the wait from 2:00
 *   to it does not count (TTC 339 at Malvern from 3:03), when that first bus comes by 3:30 (a later one is
 *   early-morning service). After its last bus there is its own next bus within that same limit, or its last bus is
 *   within the hour before 5:00 (CIV-1198), or (CIV-1332, Ryan 2026-11-03) daytime buses start within 90 minutes of it at
 *   its stop or within 400 m ("Riders are covered all night, just by a different route after 4 AM"). `handover`
 *   answers that, told whether the night's trips are written on the morning's own service day (plain 00:00-05:59) or
 *   past 24:00 on the evening's; without it the wait counts. Every night-only stretch goes through these rules,
 *   whether or not it crosses 3:30.
 * - CIV-1384 (Ryan, 2026-11-10): a night belongs to the service day it starts on. `nextDays` are the mornings after
 *   this day's evening (a Weekday's: a Weekday's and, on Friday, Saturday's; Saturday's: Sunday's; Sunday's: a
 *   Weekday's), and every night they make with this evening must pass; none passes on another day's evening. A
 *   morning with no departures at the stop leaves the evening's night on its own, so the wait after its last bus
 *   counts. A day with night service on some of its nights but none on another does not pass (null only when no
 *   night has a departure in the window). Without `nextDays` the day's own times stand in, the evening and its own
 *   morning.
 */
export function nightServicePasses(
  times: readonly number[],
  nightTimes: readonly number[],
  maxGap: number,
  handover?: NightHandover,
  nextDays?: ReadonlyArray<NextMorning>,
): boolean | null {
  if (!nextDays || nextDays.length === 0) return oneNightPasses(times, nightTimes, maxGap, handover);
  const results = nextDays.map(next => next === 'own'
    ? oneNightPasses(times, nightTimes, maxGap, handover)
    // Past 24:00 the last bus is this evening's, handed over to every following morning (handover, as before);
    // written on the next morning's day, it is handed over to that morning's own day service.
    : oneNightPasses(times, nightsStartingOn(times, nightTimes, [next])[0], maxGap, (last, onMorningDay) => (onMorningDay ? next.handover?.(last, true) : handover?.(last, false)) === true));
  if (results.every(r => r === null)) return null;
  return results.every(r => r === true);
}

/** One night: this evening's departures and one following morning's, as `nightTimes` (nightServicePasses' rules). */
function oneNightPasses(exactTimes: readonly number[], exactNightTimes: readonly number[], maxGap: number, handover?: NightHandover): boolean | null {
  // CIV-1958: a yes/no on clock minutes, so an hourly 2:54:52 bus is the timetable's 60-minute gap (NYCT Q1 overnight).
  const times = clockTimes(exactTimes), nightTimes = clockTimes(exactNightTimes);
  const inWindowAt = (t: number) => t >= STRETCH_NIGHT_START_MIN && t <= STRETCH_NIGHT_END_MIN;
  const all = [...new Set(nightTimes)].sort((a, b) => a - b);
  const inWindow = all.filter(inWindowAt);
  if (inWindow.length === 0) return null;
  if (!inWindow.every((t, i) => i === 0 || t - inWindow[i - 1] <= maxGap)) return false;
  const limit = Math.max(maxGap, NIGHT_EDGE_MAX_WAIT_MIN);
  const first = inWindow[0];
  const last = inWindow[inWindow.length - 1];
  const raw = new Set(times);
  const nightOnly = nightOnlyStretch({ times });
  if (nightOnly) {
    // Its first bus is the start of its service, as long as it starts in the night: one whose first bus in the window
    // is at or after 3:30 is early-morning service, not night service.
    if (first >= NIGHT_MIDPOINT_MIN) return false;
  } else {
    // CIV-1331: the bus before is the true last departure before the first night bus, whenever it was. Written past
    // 24:00 on the evening's day, that is the same day's raw times. Written on the morning's own day (a moved time),
    // it is that morning's earlier night trips and this evening's departures, in the same minutes (the evening's
    // 22:00 is 1320 before a first bus at 3:00 written 27:00). So a 22:00 last bus and a 3:00 first fail in both
    // notations, as does 21:55. With no bus before at all, the wait from 2:00 counts. CIV-1384: the evening is always
    // this day's own; the morning is the one nightServicePasses pairs it with (the CIV-1344/1348 checks of a morning
    // after another day's evening are that day's night now, judged on its own row).
    const before = (candidates: Iterable<number>) => { let p: number | undefined; for (const t of candidates) if (t < first && (p == null || t > p)) p = t; return p; };
    const edgeOk = (p: number | undefined) => (p == null ? first - STRETCH_NIGHT_START_MIN <= NIGHT_EDGE_MAX_WAIT_MIN : first - p <= limit);
    // Written past 24:00, the first bus follows this day's own evening, read here from all its trips.
    if (!edgeOk(raw.has(first) ? before(times) : before([...all, ...times]))) return false;
  }
  // After the last bus: written past 24:00, the same day's later raw times and the moved morning times (the #297
  // reading); written on the morning's own day, only the moved times.
  const next = all.find(t => t > last && (raw.has(last) || !raw.has(t)));
  if (nightOnly) {
    // Its own next bus within the limit; or its last bus within the hour before 5:00 (CIV-1198, Ryan 2026-10-30: night
    // networks hand over to day service inside the window); else a daytime handover.
    if (next != null && next - last <= limit) return true;
    if (STRETCH_NIGHT_END_MIN - last <= NIGHT_EDGE_MAX_WAIT_MIN) return true;
  } else return (next == null ? STRETCH_NIGHT_END_MIN - last : next - last) <= limit;
  // The night's last bus, written on the morning's own service day when its raw time is not in `times` (a plain
  // 00:00-05:59 time moved 24 hours, or an overnight-only service's shift).
  return handover?.(last, !raw.has(last)) === true;
}

/** #1322: the most daytime departures a night-only stretch may have: a stray positioning trip or two (TTC 353 has one). */
export const NIGHT_ONLY_MAX_DAY_DEPARTURES = 2;
/**
 * The daytime a night-only stretch has (almost) no departures in: 9 AM to 10 PM. CIV-1331: a night route that runs on
 * into the early morning (TTC 320 on Sundays until about 8 AM, before the subway opens) is still a night route.
 */
export const NIGHT_ONLY_DAY_START_MIN = PERIOD_MINUTES.midday.start;
export const NIGHT_ONLY_DAY_END_MIN = 22 * 60;

/** #1322: the stretch runs only at night: no regular daytime service (at most NIGHT_ONLY_MAX_DAY_DEPARTURES from 9 AM to 10 PM). */
export function nightOnlyStretch(s: Pick<Stretch, 'times'>): boolean {
  return s.times.filter(t => t >= NIGHT_ONLY_DAY_START_MIN && t < NIGHT_ONLY_DAY_END_MIN).length <= NIGHT_ONLY_MAX_DAY_DEPARTURES;
}

/**
 * D3 with the D8 midpoint: service runs at night when it has departures on both sides of the
 * 2-5am window's midpoint (3:30, which counts as the later side). `nightTimes` are GTFS minutes
 * as nightServiceDepartureTimes builds them.
 */
export function runsAcrossNightMidpoint(nightTimes: readonly number[]): boolean {
  const mid = NIGHT_MIDPOINT_MIN;
  return nightTimes.some(x => x >= STRETCH_NIGHT_START_MIN && x < mid) && nightTimes.some(x => x >= mid && x <= STRETCH_NIGHT_END_MIN);
}

/**
 * One direction's Night verdict at `gap` minutes, 2-5am.
 * - 'pass': the main stretch passes and every tail that runs at night passes (D3); for
 *   disconnected pieces, every piece that runs at night passes and at least one runs.
 * - 'partial': the daytime main stretch has no qualifying night service, but the night version
 *   of the direction (its night trips' own stretches) passes the same test: night service on part
 *   of the route, or on a night path (NYC subway 3 and 5, CTA 87). Ryan, 2026-10-15: it counts,
 *   drawn and listed on the part it runs.
 * - 'fail': neither.
 */
export type NightVerdict = 'pass' | 'partial' | 'fail';
/**
 * The tails the night verdict reads. A by-trips tail never does; nor does a CIV-4405 thin part, which is split off by its daytime
 * spacing only: the night is read along the line as before the split.
 */
const nightTail = (t: Stretch) => !t.byTrips && !t.thin;
/** The stretches a direction's full night verdict reads: the main stretch and every tail that runs at night. */
function nightVerdictStretches(d: DirectionStretches): Stretch[] {
  if (!d.main) return [];
  const running = d.tails.filter(nightTail).filter(stretchRunsAtNight);
  // Disconnected: the main stretch is only one piece, so it drops out like a tail when it does not run at
  // night (NYC subway S's 42 St shuttle).
  return d.disconnected && !stretchRunsAtNight(d.main) ? running : [d.main, ...running];
}
function fullNightVerdict(d: DirectionStretches, gap: number): boolean {
  const read = nightVerdictStretches(d);
  return read.length > 0 && read.every(t => stretchNight(t, gap) === true);
}
/** CIV-7356: the stretches a passing direction's grade was read on: its own, or its night version's when only that passes. */
export function gradedNightStretches(d: DirectionStretches, gap: number): Stretch[] {
  const verdict = directionNightVerdict(d, gap);
  return verdict === 'pass' ? nightVerdictStretches(d) : verdict === 'partial' && d.night ? nightVerdictStretches(d.night) : [];
}
export function directionNightVerdict(d: DirectionStretches, gap: number): NightVerdict {
  if (fullNightVerdict(d, gap)) return 'pass';
  // Partial only when night service does not reach the daytime main stretch's middle stop (no
  // departures on both sides of 3:30 there): the night route runs elsewhere or on part of the
  // route. A main stretch that runs at night but fails the gap test (TTC 353: 3:06-4:36 every 30,
  // a 66-minute opening gap) is a fail, whatever a short owl hop on it does.
  if (d.main && !d.disconnected && stretchRunsAtNight(d.main)) return 'fail';
  if (d.night && fullNightVerdict(d.night, gap)) return 'partial';
  return 'fail';
}

/**
 * #1267 (Ryan, 2026-10-31): the Overnight period reads the night verdict, so its value and Night
 * Service never disagree. A direction's night value is the smallest gap at which its verdict passes
 * (pass or partial), up to the window's length: at most 30 exactly when it is Night Service 30, at
 * most 60 exactly when it is Night Service 60. TTC 301 reads 30, not the 71 a 2-6am window gave it
 * across the 5-6am lull before day service. null: nothing in the direction runs at night (D3: no
 * stretch with departures on both sides of 3:30), as for day service that starts at 4:48 (TTC 102),
 * or no gap of 60 or less passes: Night Service's longest grade, so a wait like TTC 504's 172 minutes
 * is not overnight service (#1267, pending Ryan's OK). `wholeDirection`: only a full pass counts, not one on the night version alone
 * (the direction's card row, which stands for the whole direction: NYC subway 3 to New Lots Av
 * runs every 20 at night on its night path, but 220 minutes apart at the row's own stops).
 */
/**
 * #1267: the longest Overnight value; a direction that passes only above it has none (Night Service's 60 grade).
 * CIV-1329 (Ryan, 2026-11-04): the 90 grade is the Night Service page's only, so the Overnight view stays at 60.
 */
export const NIGHT_OVERNIGHT_MAX_VALUE: number = OVERNIGHT_NIGHT_GRADE;

export function directionNightValue(d: DirectionStretches, wholeDirection = false): number | null {
  const stretches = [d.main, ...d.tails.filter(nightTail), ...(wholeDirection ? [] : [d.night?.main, ...(d.night?.tails ?? [])])];
  if (!stretches.some(st => st != null && stretchRunsAtNight(st))) return null;
  const max = NIGHT_OVERNIGHT_MAX_VALUE;
  const passes = (gap: number) => (wholeDirection ? directionNightVerdict(d, gap) === 'pass' : directionNightVerdict(d, gap) !== 'fail');
  if (!passes(max)) return null;
  // The verdict only gets easier as the gap grows (the edge allowance stays 60 up to here).
  let lo = 1, hi = max;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (passes(mid)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/**
 * CIV-1349: a stop's full-window wait when its night verdict fails at the Overnight cap: the smallest gap above the
 * cap at which the verdict passes, read by the same rule (NJT 143 on a Sunday morning: 64, Saturday's gap; a last
 * bus at 23:10 before a first at 2:00: 190), searched up to a day. null when no gap passes (its first night bus is
 * over an hour from 2:00 with nothing before it; a night-only stretch starting after 3:30), so the stop shows no
 * value rather than a better one. undefined when no night service crosses 3:30: the verdict never ran, and the plain
 * period reading stands as before.
 */
export function stopNightWait(d: DirectionStretches): number | null | undefined {
  if (![d.main, ...d.tails.filter(nightTail)].some(st => st != null && stretchRunsAtNight(st))) return undefined;
  const day = MINUTES_PER_DAY;
  const passes = (gap: number) => directionNightVerdict(d, gap) === 'pass';
  if (!passes(day)) return null;
  // Easier as the gap grows, as in directionNightValue: the edge limit is the gap itself past the hour.
  let lo = NIGHT_OVERNIGHT_MAX_VALUE + 1, hi = day;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (passes(mid)) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/**
 * The trips that shape a direction's night version: those running in the first half of the 2-5am
 * window (2:00-3:30) at some stop, the owl. Day trips that only start up after 3:30 (CTA 87's
 * full-route trips from 3:29 on) would stretch it back over the whole route. The night version is
 * then measured with every trip of the direction.
 */
export function nightOnlyTrips(trips: readonly DirectionTrip[]): DirectionTrip[] {
  const mid = (STRETCH_NIGHT_START_MIN + STRETCH_NIGHT_END_MIN) / 2;
  const inWindow = (t: number) => t >= STRETCH_NIGHT_START_MIN && t < mid;
  return trips.filter(trip => trip.visits.some(v => inWindow(v.minutes) || inWindow(v.minutes + MINUTES_PER_DAY)));
}

/**
 * Release diff gate, CIV-6050: does the new file still have the ordinary service? The map shows the week that is running, so a
 * holiday or a break takes lines and trips off it with nothing lost. The new output carries each line's trips this week and
 * in the file's ordinary weeks (ordinaryServiceByLine); the checks here read them, and a loss they explain is listed, not held.
 * A line the file runs this week that the output lacks is never explained: that is a processing fault, the same file or not.
 */
import { tallyDepartures } from '../shared/combinedService.js';
import { MAX_DROP_FRACTION } from './dropGuard.js';
import type { DayTrips, LineService } from './ordinaryService.js';
import type { ArtifactSummary } from './releaseDiffSummary.js';
import { GATE_DAYS, halvesOrDoubles, routeIdOfSignature } from './releaseDiffRules.js';

const runs = (trips: DayTrips | undefined): boolean => !!trips && trips.some(n => n > 0);
const DAY_SLOTS = [0, 1, 2] as const;
/** The share of the live service that must be left, as the drop guard has it. */
const KEPT = 1 - MAX_DROP_FRACTION;

/** The live summary with its remembered lines beside the drawn ones, for the checks that look for lost lines. */
export function withOutLines(live: ArtifactSummary): ArtifactSummary {
  const out = Object.entries(live.carriedService?.out ?? {});
  if (out.length === 0) return live;
  return {
    ...live,
    routeSignatures: [...new Set([...live.routeSignatures, ...out.flatMap(([line, o]) => o.ends.map(ends => `${line}|${ends}`))])].sort(),
    lineRouteIds: { ...Object.fromEntries(out.map(([line, o]) => [line, o.routeIds])), ...live.lineRouteIds },
    lineLongNames: { ...Object.fromEntries(out.flatMap(([line, o]) => (o.name ? [[line, o.name]] : []))), ...live.lineLongNames },
  };
}

export interface WeekEvidence {
  /** Both outputs were built from the same zip: only the week moved, so whatever the file says of this week is the agency's own. */
  sameFile: boolean;
  /** The file has trips for the line in the week read. */
  runsNow(line: string): boolean;
  /** The line is out this week and the file runs it again in an ordinary week about as live had it: the date it is back. */
  backOn(line: string): string | null;
  /** The line's frequency moved only because one side's week isn't ordinary: in an ordinary week the two are about the same. */
  movedByWeek(line: string): boolean;
  /** The file has no ordinary week left: it can't say whether what is out this week comes back. */
  endsFirst: boolean;
  /** The live map shows a holiday or break week, as its own file says (a line out for a season is remembered for months, so it is no sign). */
  liveUnusual: boolean;
  /** Every line live has, drawn or remembered (carriedService). */
  liveLines: readonly string[];
  /** What live ran of the line in an ordinary week, as far as it is known. */
  before(line: string): DayTrips | undefined;
  /**
   * The week explains a drop, and this week's output falls no further than the file does: in ordinary weeks the agency keeps
   * its departures on every day type; or the file is the one live was built from and ends before an ordinary week, so its
   * calendar moved and nothing was taken out (Guelph and Milton, whose December files end January 2). A file that runs on
   * without the service is held, the same one or not (LADOT: 21 lines end December 31).
   */
  dropExplained: boolean;
  /**
   * The file's ordinary weeks have fewer departures than live had in one, where live's own week hides it (a holiday map is
   * already small, so the drop guard sees no drop): each day type it falls on, or none.
   */
  ordinaryDrop: string[];
  /** A day type with no trips this week that the file's ordinary weeks keep. */
  dayExplained(day: string): boolean;
}

/** The evidence, or null where the new output carries none (the voted week, or an older artifact). Pure. */
export function weekEvidence(live: ArtifactSummary, next: ArtifactSummary): WeekEvidence | null {
  const lines = next.ordinaryService;
  if (!lines) return null;
  const sameFile = !!live.builtFeed && live.builtFeed === next.builtFeed;
  const carried = live.carriedService;
  const liveLines = [...new Set([...live.routeSignatures.map(routeIdOfSignature), ...Object.keys(carried?.out ?? {}), ...Object.keys(carried?.ordinary ?? {})])];
  /** What live ran in an ordinary week: its own record of it, else what it carried on from the map before, else what its file ran that week, else (an older artifact) as its output has it.
   * The file's trips come before the output's departures (CIV-6744): the next file is counted in trips, and one trip of an "every N minutes" timetable is a day of departures. */
  const before = (line: string): DayTrips | undefined => {
    const ordinary = live.ordinaryService?.[line]?.ordinary;
    if (runs(ordinary)) return ordinary;
    const drawn = live.lineTrips?.[line], thatWeek = live.ordinaryService?.[line]?.now;
    return carried?.out?.[line]?.trips ?? carried?.ordinary?.[line] ?? (runs(drawn) && runs(thatWeek) ? thatWeek : drawn);
  };
  const ordinaryHolds = (line: string): boolean => {
    const was = before(line), will = lines[line]?.ordinary;
    if (!runs(will)) return false;
    return !was || DAY_SLOTS.every(i => was[i] === 0 || (will![i] > 0 && (will![i] >= was[i] || !halvesOrDoubles(was[i], will![i]))));
  };
  const unusual = (s: LineService | undefined): boolean => !!s && DAY_SLOTS.some(i => s.ordinary[i] > 0 && s.now[i] < s.ordinary[i] * KEPT);
  const total = (all: Iterable<DayTrips | undefined>): DayTrips => {
    const sum: DayTrips = [0, 0, 0];
    for (const trips of all) if (trips) for (const i of DAY_SLOTS) tallyDepartures(sum, i, trips[i]);
    return sum;
  };
  const now = total(Object.values(lines).map(s => s.now));
  const ordinary = total(Object.values(lines).map(s => s.ordinary));
  const was = total(liveLines.map(before));
  // CIV-6744: a line live's own file runs only in the holiday week (none in the ordinary weeks it has) is no ordinary service to lose.
  const liveHasOrdinary = Object.values(live.ordinaryService ?? {}).some(s => runs(s.ordinary));
  const holidayOnly = (line: string): boolean => liveHasOrdinary && !!live.ordinaryService?.[line] && !runs(live.ordinaryService[line].ordinary) && !carried?.out?.[line] && !carried?.ordinary?.[line];
  const wasOrdinary = total(liveLines.filter(line => !holidayOnly(line)).map(before));
  const liveShown = total(Object.values(live.lineTrips ?? {}));
  const shown = total(Object.values(next.lineTrips ?? {}));
  const liveNow = live.ordinaryService ? total(Object.values(live.ordinaryService).map(s => s.now)) : ordinary;
  const endsFirst = DAY_SLOTS.every(i => ordinary[i] === 0);
  const keeps = (i: 0 | 1 | 2): boolean => was[i] === 0 || ordinary[i] >= was[i] * KEPT;
  // The output's departures per trip in the file, against live's: a rebuild that loses trips the file has this week is a fault.
  // With no such ratio to go by, the output must have most of the file's own trips.
  const asFiled = (i: 0 | 1 | 2): boolean => shown[i] >= KEPT * now[i] * (liveNow[i] === 0 ? 1 : liveShown[i] / liveNow[i]);
  const explained = endsFirst ? sameFile && DAY_SLOTS.some(i => now[i] < was[i]) : DAY_SLOTS.some(i => now[i] < ordinary[i]) && DAY_SLOTS.every(keeps);
  const liveHides = (i: 0 | 1 | 2): boolean => !!live.ordinaryService && liveNow[i] < wasOrdinary[i] * KEPT;
  const ordinaryFell = (i: 0 | 1 | 2): boolean => wasOrdinary[i] > 0 && ordinary[i] < wasOrdinary[i] * KEPT;
  return {
    sameFile,
    endsFirst,
    liveUnusual: live.unusualWeek != null,
    liveLines,
    before,
    runsNow: line => runs(lines[line]?.now),
    backOn: line => (!runs(lines[line]?.now) && ordinaryHolds(line) ? lines[line]?.back ?? null : null),
    movedByWeek: line => (unusual(lines[line]) || unusual(live.ordinaryService?.[line])) && (sameFile || ordinaryHolds(line)),
    dropExplained: explained && DAY_SLOTS.every(asFiled),
    ordinaryDrop: endsFirst ? [] : DAY_SLOTS.filter(i => liveHides(i) && ordinaryFell(i)).map(i => `${GATE_DAYS[i]} ${wasOrdinary[i]} -> ${ordinary[i]}`),
    dayExplained: day => {
      const i = GATE_DAYS.indexOf(day as (typeof GATE_DAYS)[number]) as 0 | 1 | 2 | -1;
      return i !== -1 && now[i] === 0 && ((sameFile && endsFirst) || (ordinary[i] > 0 && keeps(i)));
    },
  };
}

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

export interface WeekEvidence {
  /** Both outputs were built from the same zip: only the week moved, so whatever the file says of this week is the agency's own. */
  sameFile: boolean;
  /** The file has trips for the line in the week read. */
  runsNow(line: string): boolean;
  /** The line is out this week and the file runs it again in an ordinary week about as live had it: the date it is back. */
  backOn(line: string): string | null;
  /** The line's frequency moved only because one side's week isn't ordinary: in an ordinary week the two are about the same. */
  movedByWeek(line: string): boolean;
  /** In ordinary weeks the agency keeps its departures on every day type, and this week's output falls no further than the file does. */
  dropExplained: boolean;
  /** A day type with no trips this week that the file's ordinary weeks keep. */
  dayExplained(day: string): boolean;
}

/** The evidence, or null where the new output carries none (the voted week, or an older artifact). Pure. */
export function weekEvidence(live: ArtifactSummary, next: ArtifactSummary): WeekEvidence | null {
  const lines = next.ordinaryService;
  if (!lines) return null;
  const sameFile = !!live.builtFeed && live.builtFeed === next.builtFeed;
  const liveLines = [...new Set(live.routeSignatures.map(routeIdOfSignature))];
  /** What live ran in an ordinary week: its own record of it, else (an older artifact, or a file that had none) as its output has it. */
  const before = (line: string): DayTrips | undefined => {
    const ordinary = live.ordinaryService?.[line]?.ordinary;
    return runs(ordinary) ? ordinary : live.lineTrips?.[line];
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
  const liveShown = total(Object.values(live.lineTrips ?? {}));
  const shown = total(Object.values(next.lineTrips ?? {}));
  const liveNow = live.ordinaryService ? total(Object.values(live.ordinaryService).map(s => s.now)) : ordinary;
  const keeps = (i: 0 | 1 | 2): boolean => sameFile || was[i] === 0 || ordinary[i] >= was[i] * KEPT;
  // The output's departures per trip in the file, against live's: a rebuild that loses trips the file has this week is a fault.
  const asFiled = (i: 0 | 1 | 2): boolean => liveNow[i] === 0 || shown[i] >= KEPT * now[i] * (liveShown[i] / liveNow[i]);
  return {
    sameFile,
    runsNow: line => runs(lines[line]?.now),
    backOn: line => (!runs(lines[line]?.now) && ordinaryHolds(line) ? lines[line]?.back ?? null : null),
    movedByWeek: line => (unusual(lines[line]) || unusual(live.ordinaryService?.[line])) && (sameFile || ordinaryHolds(line)),
    dropExplained: DAY_SLOTS.some(i => now[i] < ordinary[i]) && DAY_SLOTS.every(i => keeps(i) && asFiled(i)),
    dayExplained: day => {
      const i = GATE_DAYS.indexOf(day as (typeof GATE_DAYS)[number]) as 0 | 1 | 2 | -1;
      return i !== -1 && now[i] === 0 && (sameFile || (ordinary[i] > 0 && keeps(i)));
    },
  };
}

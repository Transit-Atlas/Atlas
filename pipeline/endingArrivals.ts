import { isClosedStop } from './lastOpenStop.js';
import { boardsAt } from './stopEligibility.js';

/** By stop, when trips arrive there at the end of their run (CIV-7591). */
export type EndingArrivals = Map<string, number[]>;

const countOf = (list: readonly number[], minute: number) => list.reduce((n, m) => n + (m === minute ? 1 : 0), 0);

/**
 * Whether a trip takes riders anywhere from a stop time: some later stop is open, not closed both ways (pickup_type and
 * drop_off_type 1, CIV-4022's closed stop). LA Metro 40 runs on from Patsaouras Transit Plaza to a closed layover, so its
 * trips end at the plaza for anyone riding. A last stop marked no drop-off alone (TTC 29A's loop) is not closed.
 * With `at` (the stop, read as the station holding it), some later open stop must also be somewhere else: a bus that sets down at one bay and
 * ends at another bay of the same station takes nobody anywhere, from that bay or the station (VTA 70 and 71 at Milpitas BART). A shuttle whose every open stop is in the one station does:
 * it rides on to any other stop there.
 */
export function makeRidesOn(stopTimesByTripId: { get(tripId: string): readonly { stop_id?: string; stop_sequence?: string | number; pickup_type?: string; drop_off_type?: string }[] | undefined }, childToParent: ReadonlyMap<string, string> = new Map()) {
  const lastOpen = new Map<string, { seq: number; stopId?: string }>();
  const within = (stopId: string | undefined, at: string) => stopId === at || (stopId !== undefined && childToParent.get(stopId) === at);
  return (tripId: string, stopSequence: string | number, stop?: string): boolean => {
    const at = stop === undefined ? undefined : childToParent.get(stop) ?? stop;
    let last = lastOpen.get(tripId);
    if (last === undefined) {
      last = { seq: -Infinity };
      for (const st of stopTimesByTripId.get(tripId) ?? []) if (!isClosedStop(st) && Number(st.stop_sequence) > last.seq) last = { seq: Number(st.stop_sequence), stopId: st.stop_id };
      lastOpen.set(tripId, last);
    }
    if (Number(stopSequence) >= last.seq) return false;
    if (at === undefined || !within(last.stopId, at)) return true;
    const rows = stopTimesByTripId.get(tripId) ?? [];
    const later = rows.filter(st => Number(st.stop_sequence) > Number(stopSequence) && !isClosedStop(st));
    if (rows.some(st => !isClosedStop(st) && !within(st.stop_id, at))) return later.some(st => !within(st.stop_id, at));
    const here = rows.find(st => Number(st.stop_sequence) === Number(stopSequence))?.stop_id;
    return later.some(st => st.stop_id !== here);
  };
}

/**
 * Whether the same trip also takes riders from `at` on an earlier visit. The stop index keeps one visit of a loop, the first its file lists: a file
 * out of order gives the arrival that closes it (YCAT 5 at 3rd Street @ Gila: the 9:25 AM bus is listed by its 10:17 return). That bus isn't one that only ends there.
 */
export function makeLeavesEarlier(stopTimesByTripId: Parameters<typeof makeRidesOn>[0], childToParent: ReadonlyMap<string, string>, ridesOn: ReturnType<typeof makeRidesOn>) {
  return (tripId: string, stopSequence: string | number, at: string): boolean => (stopTimesByTripId.get(tripId) ?? []).some(st =>
    Number(st.stop_sequence) < Number(stopSequence) && (st.stop_id === at || childToParent.get(st.stop_id ?? '') === at) && boardsAt(st) && ridesOn(tripId, st.stop_sequence!, at));
}

/** Records one trip's arrival at its last stop. */
export function addEnding(endings: EndingArrivals, stopId: string, mins: number): void {
  const list = endings.get(stopId);
  if (list) list.push(mins); else endings.set(stopId, [mins]);
}

/** Each direction twin's ending arrivals, kept beside the twin. */
export function createEndings() {
  const endingsOf = new WeakMap<Map<string, number[]>, EndingArrivals>();
  const endingsFor = (twin: Map<string, number[]>): EndingArrivals => {
    let endings = endingsOf.get(twin);
    if (!endings) { endings = new Map(); endingsOf.set(twin, endings); }
    return endings;
  };
  return { endingsOf, endingsFor };
}

/**
 * Frequency expansion, called before the minute joins the twin: the twin holds each generated minute once, so an arrival
 * is an ending only while nothing leaves at that minute.
 */
export function recordGenerated(endingsFor: (twin: Map<string, number[]>) => EndingArrivals, twin: Map<string, number[]>, stopId: string, mins: number, leaves: boolean): void {
  const endings = endingsFor(twin);
  if (!leaves) {
    if (!twin.get(stopId)?.includes(mins)) addEnding(endings, stopId, mins);
    return;
  }
  const list = endings.get(stopId);
  if (list?.includes(mins)) endings.set(stopId, list.filter(m => m !== mins));
}

/**
 * A stop's list without the trips that end there. `served` is the direction's own list at the stop, arrivals included: a
 * minute keeps as many of its visits as leave then, so a bus leaving as another ends is never lost. A list of one destination or
 * path holds only some of the direction's trips, so it also gives up its own (`ownEnding`): a bus to another destination leaving in
 * the same minute doesn't keep the one that ends. `own` is the row's own list: it can run on another weekday than its direction is
 * read on (a Friday-only path), so its buses that leave always stay, whatever ends in that minute on the direction's day.
 */
export function withoutEndings(list: readonly number[], ending: readonly number[] = [], served: readonly number[], ownEnding: readonly number[] = [], own: readonly number[] = []): number[] {
  if (ending.length === 0 && ownEnding.length === 0) return [...list];
  const left = new Map([...new Set([...ending, ...ownEnding])].map(m => {
    const inDirection = countOf(served, m), directionLeaves = inDirection > 0 ? inDirection - countOf(ending, m) : Infinity;
    const others = Math.max(0, Math.min(directionLeaves, countOf(list, m) - countOf(ownEnding, m)));
    return [m, Math.max(others, countOf(own, m) - countOf(ownEnding, m))];
  }));
  return list.filter(m => {
    const n = left.get(m);
    if (n === undefined) return true;
    if (n === 0) return false;
    left.set(m, n - 1);
    return true;
  });
}

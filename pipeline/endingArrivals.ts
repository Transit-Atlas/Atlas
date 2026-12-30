import { isClosedStop } from './lastOpenStop.js';

/**
 * Whether a trip takes riders anywhere from a stop time: some later stop is open, not closed both ways (pickup_type and
 * drop_off_type 1, CIV-4022's closed stop). LA Metro 40 runs on from Patsaouras Transit Plaza to a closed layover, so its
 * trips end at the plaza for anyone riding. A last stop marked no drop-off alone (TTC 29A's loop) is not closed.
 * With `at` (the stop, or the station holding it), some later open stop must also be somewhere else: a bus that sets down at one bay and
 * ends at another bay of the same station takes nobody anywhere from that station. A shuttle whose every open stop is in the one station does:
 * it rides on to any other stop there.
 */
export function makeRidesOn(stopTimesByTripId: { get(tripId: string): readonly { stop_id?: string; stop_sequence?: string | number; pickup_type?: string; drop_off_type?: string }[] | undefined }, childToParent: ReadonlyMap<string, string> = new Map()) {
  const lastOpen = new Map<string, { seq: number; stopId?: string }>();
  const within = (stopId: string | undefined, at: string) => stopId === at || (stopId !== undefined && childToParent.get(stopId) === at);
  return (tripId: string, stopSequence: string | number, at?: string): boolean => {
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

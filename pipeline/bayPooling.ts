import type { PeriodKey } from '../shared/config.js';

/**
 * CIV-4675: a row's last stop split across the bays of one station. Where the row's trips only arrive at several child
 * stops of one parent station (TTC 66 to Old Mill: its buses alternate between Bus Bay 2 and Bus Bay 3), each bay alone
 * read half the buses (every 25 late, when a bus reaches the station every 13). Each of those bays reads all of the
 * row's arrivals at the station's bays together. Only arrive-only stops (#2271), only bays the row itself ends at, and
 * only where the parent station is named in the feed (parent_station): nothing else re-counts.
 */
export interface BayValues {
  hw?: number;
  periods?: Partial<Record<PeriodKey, number>>;
  coverage?: Partial<Record<PeriodKey, number | null>>;
}

/**
 * The split bays of each of the row's arrive-only bays: every child stop of its parent station where the trips to the
 * row's destination (its headsign) only arrive. TTC 66's patterns to Old Mill Station each end at one bay (Bay 2 or
 * Bay 3), so the bays of a row's station come from the headsign's arrivals, not the row's own. Stations with one such
 * bay are left alone.
 */
export function splitBayGroups(
  arriveOnly: Iterable<string>,
  childToParent: ReadonlyMap<string, string>,
  destinationBays: Iterable<string> = [],
): Map<string, string[]> {
  const byStation = new Map<string, Set<string>>();
  const add = (stopId: string) => {
    const station = childToParent.get(stopId);
    if (station && station !== stopId) (byStation.get(station) ?? byStation.set(station, new Set()).get(station)!).add(stopId);
  };
  const own = [...arriveOnly];
  const ownStations = new Set(own.map(stopId => childToParent.get(stopId)).filter((s): s is string => !!s));
  for (const stopId of own) add(stopId);
  for (const stopId of destinationBays) if (ownStations.has(childToParent.get(stopId) ?? '')) add(stopId);
  const out = new Map<string, string[]>();
  for (const stopId of own) {
    const bays = byStation.get(childToParent.get(stopId) ?? '');
    if (bays && bays.size > 1 && stopId !== childToParent.get(stopId)) out.set(stopId, [...bays].sort());
  }
  return out;
}

/**
 * Each split bay's values read from the arrivals to the row's destination at every bay of its station (`listAt`), by
 * the shared stop-value counter (`valuesOf`: rowStopValues.computeStopValues over one list).
 */
export function pooledBayValues(
  arriveOnly: Iterable<string>,
  childToParent: ReadonlyMap<string, string>,
  destinationBays: Iterable<string>,
  listAt: (stopId: string) => readonly number[] | undefined,
  valuesOf: (times: number[]) => BayValues,
): Map<string, BayValues> {
  const out = new Map<string, BayValues>();
  const byKey = new Map<string, BayValues | null>();
  for (const [stopId, bays] of splitBayGroups(arriveOnly, childToParent, destinationBays)) {
    const key = bays.join('|');
    if (!byKey.has(key)) {
      const times = bays.flatMap(bay => [...(listAt(bay) ?? [])]).sort((x, y) => x - y);
      byKey.set(key, times.length > 0 ? valuesOf(times) : null);
    }
    const values = byKey.get(key);
    if (values) out.set(stopId, values);
  }
  return out;
}

/**
 * A stop's period values with the pooled bay values laid over them: the pooled value where it gives one and the stop has
 * none or a longer one, the stop's own elsewhere, so a bay's value is never emptied and never gets longer. Pooling only
 * adds buses: where the bay's own value is already shorter, it read more of them (a shared-stop pool of other routes,
 * Saskatoon 9 at City Centre) and stands.
 */
export function withBayPeriods<V extends number | null>(own: Partial<Record<PeriodKey, V>> | undefined, pooled: Partial<Record<PeriodKey, V | null>> | undefined): Partial<Record<PeriodKey, V>> | undefined {
  if (!pooled) return own;
  const out: Partial<Record<PeriodKey, V>> = { ...(own ?? {}) };
  for (const [pk, v] of Object.entries(pooled) as [PeriodKey, V | null][]) {
    const was = out[pk];
    if (v != null && (was == null || (typeof v === 'number' && typeof was === 'number' && v < was))) out[pk] = v;
  }
  return Object.keys(out).length ? out : own;
}

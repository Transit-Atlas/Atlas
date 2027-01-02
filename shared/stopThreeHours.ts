/**
 * CIV-6924: the hours a row's 3 buses leave a stop, first to last, as the stop-times file holds them. A stop has no times of its own there where they read as the
 * measuring stop's (stopPeriodEdges), so the card couldn't name an hour and kept "every 90 min" (TARTA 10 at Superior & Elm, Saturday 3–7 PM). Kept apart
 * from those times on purpose: other readers take a missing entry there to mean "as at the measuring stop".
 */
import type { PeriodKey } from './config.js';
import { isAtPackedPlaces, packedPlaces } from './packedPlaces.js';

/** stop id -> period -> [first bus's hour, last bus's hour], 24 and 25 after midnight. Only where exactly 3 of the row's own buses leave. */
export type ThreeBusHours = Record<string, Partial<Record<PeriodKey, [first: number, last: number]>>>;
/** Per period: hours ("15-18") -> stops (packedPlaces). */
export type PackedThreeBusHours = Partial<Record<PeriodKey, Record<string, string>>>;

export function packThreeBusHours(stops: ThreeBusHours, order: readonly string[]): PackedThreeBusHours {
  const at = new Map<string, string[]>(), out: PackedThreeBusHours = {};
  for (const [stopId, periods] of Object.entries(stops)) for (const [period, hours] of Object.entries(periods)) {
    const id = `${period} ${hours.join('-')}`;
    at.set(id, [...(at.get(id) ?? []), stopId]);
  }
  for (const [id, ids] of at) {
    const [period, hours] = id.split(' ') as [PeriodKey, string];
    (out[period] ??= {})[hours] = packedPlaces(ids, order);
  }
  return out;
}

/** The hours at `stopIds`; undefined where there are none. */
export function threeBusHoursAt(packed: PackedThreeBusHours, order: readonly string[], stopIds: readonly string[]): ThreeBusHours | undefined {
  let out: ThreeBusHours | undefined;
  for (const stopId of stopIds) for (const [period, byHours] of Object.entries(packed) as [PeriodKey, Record<string, string>][]) for (const [hours, stops] of Object.entries(byHours)) {
    if (isAtPackedPlaces(stops, order, stopId)) ((out ??= {})[stopId] ??= {})[period] = hours.split('-').map(Number) as [number, number];
  }
  return out;
}

import { sixtiethsToTenth } from '../shared/liveFormat';
import { totalDepartures } from '../shared/combinedService';
import type { RouteServiceAmount } from '../shared/serviceAmounts';

/** CIV-6327 (Strategy, 2026-12-25; worded in answerNotes' sameTimeTrips): trips beside a total that run at exactly another trip's stops and times: the file can't say whether they are extra vehicles or repeats. */
export type SameTime = RouteServiceAmount['sameTime'];

/** Several routes' or route ids' same-time trips as one. */
export const addSameTime = (parts: readonly SameTime[]): SameTime => ({
  trips: totalDepartures(parts.map(p => p.trips)),
  tripMinutes: parts.reduce((n, p) => n + p.tripMinutes, 0),
  km: parts.reduce((n, p) => n + p.km, 0),
});

/** The field an answer carries beside its trips, hours and km, none of which count these; nothing where there are none. */
export const sameTimeField = (same: SameTime, km: boolean) =>
  (same.trips ? { sameTimeTrips: { trips: same.trips, tripHours: sixtiethsToTenth(same.tripMinutes), ...(km ? { km: Math.round(same.km) } : {}) } } : {});

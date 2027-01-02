import type { ShapeProperties, TimePeriod } from './cardTypes';
import { stopRowKeptAsMain } from './stopCardsKeptAsMain';

/** The night's buses as saved: the first's and last's minutes and how many (stopNightDepartures). */
export const nightEdgeAt = (p: ShapeProperties, stopId: string): readonly [number, number, number] | undefined => p.stopNightDepartures?.[stopId] || undefined;

/** Whether the row's file says which night its 2 to 6 AM buses belong to; a file without that reads the night as before (CIV-7567). */
export const readsNightCounts = (p: ShapeProperties, period: TimePeriod): boolean => period === 'overnight' && p.nightsCounted === true;

/**
 * CIV-7567: how many of the row's own overnight buses are at the stop on the day whose night they belong to, where its counts there read otherwise
 * (stopNightDepartures); null where that isn't known; undefined where its counts stand, as for a line kept by name.
 */
export const nightTripsAt = (p: ShapeProperties, period: TimePeriod, stopId: string): number | null | undefined =>
  (period !== 'overnight' || p.stopNightDepartures?.[stopId] === undefined || stopRowKeptAsMain(p, period, stopId) ? undefined : nightEdgeAt(p, stopId)?.[2] ?? (p.stopNightDepartures[stopId] === 0 ? 0 : null));

/**
 * CIV-6506 (Atlas-Internal#1965): overnight, a destination with buses of its own leaving one of the stop's points. Overnight rows
 * read the night verdict (CIV-1764), never a stop figure, so a destination with no overnight stop figure there still has a row:
 * TTC 320 at 11902 (Yonge at Queens Quay), weekday, listed Steeles only while 8 Eglinton buses leave between 4:46 and 5:53 AM.
 * Such a row has no night figure of its own there, so it reads its trips, never the direction's verdict (it read Steeles'
 * "every 15" for those 8 buses). CIV-7591: only buses that leave count (AC Transit 1T at San Leandro BART: all 8 end there).
 */
export function ownOvernightTripsAt(p: ShapeProperties, period: TimePeriod, stopId: string): boolean {
  return period === 'overnight' && ((nightTripsAt(p, period, stopId) ?? (p.stopLeavingValues?.[stopId]?.trips ?? p.stopOwnDepartures?.[stopId])?.overnight) ?? 0) > 0;
}

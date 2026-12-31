import type { ShapeProperties, TimePeriod } from './cardTypes';

/**
 * CIV-6506 (Atlas-Internal#1965): overnight, a destination with buses of its own leaving one of the stop's points. Overnight rows
 * read the night verdict (CIV-1764), never a stop figure, so a destination with no overnight stop figure there still has a row:
 * TTC 320 at 11902 (Yonge at Queens Quay), weekday, listed Steeles only while 8 Eglinton buses leave between 4:46 and 5:53 AM.
 * Such a row has no night figure of its own there, so it reads its trips, never the direction's verdict (it read Steeles'
 * "every 15" for those 8 buses). CIV-7591: only buses that leave count (AC Transit 1T at San Leandro BART: all 8 end there).
 */
export function ownOvernightTripsAt(p: ShapeProperties, period: TimePeriod, stopId: string): boolean {
  return period === 'overnight' && ((p.stopLeavingValues?.[stopId]?.trips ?? p.stopOwnDepartures?.[stopId])?.overnight ?? 0) > 0;
}

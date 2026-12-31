import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { CardRow, CardSharedRow } from './routeCardRowTypes';
import type { PeriodKey } from './config';

/**
 * CIV-6520 (Strategy, 2026-12-25): a row whose buses reach the same place by two paths that don't take turns reads its own path (tripSetShadow's
 * mergedTailOf), so its trips can be fewer than the buses under its sign that go there. True where they are: counted at the stop both paths
 * share and at the row's last stop, whichever has more. Comes off with CIV-7251, which counts a destination's buses on every path.
 */
export function splitPathsHaveMore(d: ShapeProperties, period: TimePeriod, trips: number): boolean {
  if (d.splitPathStop == null || period === 'all') return false;
  const at = (id: string | undefined) => (id != null ? d.stopOwnDepartures?.[id]?.[period] ?? 0 : 0);
  return Math.max(at(d.splitPathStop), at(d.stopOrder?.at(-1))) > trips;
}

/**
 * The card's rows, with the no-number word in place of a trip count that leaves such buses out (LA Metro 236 to Sylmar Station, weekday
 * 6 to 9 AM: 3 trips on its path, 6 buses go there). Applied last, so no other line, colour or filter changes. A set-off row (CIV-7057) has counted its own.
 */
export function withoutSplitPathCounts<R extends CardRow>(rows: R[], period: TimePeriod, noNumberWord: string): R[] {
  return rows.map(row => (row.night || row.setOff || row.feature.splitPathStop == null ? row : {
    ...row,
    display: (hoveredHour: number | null) => {
      const shown = row.display(hoveredHour);
      const trips = shown.value.tripCount;
      if (trips == null || !splitPathsHaveMore(row.feature, period, trips)) return shown;
      return { ...shown, value: { ...shown.value, isLimited: true, rowNoRegular: true, edgeText: undefined, tripCount: undefined, tripSpan: undefined, tripHours: undefined }, limitedLabel: noNumberWord };
    },
  }));
}

/** The Shared stretch line, as the build kept it for the part of the day (sharedStopLine), else as the card reads it. A line the card leaves out stays out. */
export function withSharedStopLine(shared: CardSharedRow | null, directionFeatures: readonly ShapeProperties[], period: TimePeriod): CardSharedRow | null {
  const kept = shared && directionFeatures.find(d => d.sharedStopLine?.[period as PeriodKey])?.sharedStopLine?.[period as PeriodKey];
  return kept ? { label: shared!.label, hover: shared!.hover, ...kept } : shared;
}

/**
 * The rows whose line the build kept from the stop their two paths share (sharedStopRow). A count of trips stays off the reading without trip words,
 * which decides the map's irregular lines (CIV-6775).
 */
export function withSharedStopRows<R extends CardRow>(rows: R[], period: TimePeriod): R[] {
  return rows.map(row => {
    const line = row.night || row.setOff ? undefined : row.feature.sharedStopRow?.[period as PeriodKey];
    if (!line || (row.feature.withoutTripWords && line.value.tripCount != null)) return row;
    return { ...row, display: (hoveredHour: number | null) => (hoveredHour == null ? line : row.display(hoveredHour)) };
  });
}

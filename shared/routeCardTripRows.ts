import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { CardRow, CardRowDisplay } from './routeCardRowTypes';
import { fewOwnTripsWords, type TripWords } from './keptRowWords';
import { tooFewForDirectionNumber } from './rowTrips';

/**
 * CIV-6775: a row left with the no-number word says its trips where it has 1 to 3 of its own. The words only, once everything else
 * about the row is settled: its value still reads as having no number, so the map, its colours and the filter don't change. A row
 * for a branch with no feature of its own holds the main row's trips, and a pooled row speaks for other rows' trips too, so both keep the word.
 * `noNumberWord` is that word as the row draws it.
 */
export function saysFewTrips(row: CardRow, pooled: ShapeProperties | undefined, period: TimePeriod, noNumberWord: string): CardRow {
  const few = row.night || row.borrowedFeature || row.feature.withoutTripWords || row.feature === pooled ? undefined : fewOwnTripsWords(row.feature, period);
  if (!few) return row;
  const saidTrips = (hoveredHour: number | null): CardRowDisplay => {
    const shown = row.display(hoveredHour);
    // Strategy, 2026-12-23: a hovered or tapped hour with no figure of its own keeps the words, never a blank row (TARTA 10, weekday evening)
    // or "Irregular" (NJ Transit 400).
    if (hoveredHour != null) {
      if ((shown.value.shownHeadway ?? shown.value.headway) != null || shown.value.headwayLabel != null) return shown;
      const resting = saidTrips(null);
      return resting.value.tripCount != null ? resting : shown;
    }
    // A number its branch's piece gives is held to the 4-trip rule too (NJ Transit 113 to Dunellen South Ave, weekday evening: 2 buses, "every 120").
    const number = shown.limitedLabel == null && shown.value.edgeText == null ? shown.value.shownHeadway ?? shown.value.headway : undefined;
    const tooFew = number != null && tooFewForDirectionNumber(row.feature, period, number, false);
    if (!tooFew && (shown.limitedLabel == null || shown.limitedLabel !== noNumberWord)) return shown;
    const noNumber = tooFew ? { displayH: undefined, headway: undefined, shownHeadway: undefined, shownThen: undefined, headwayLabel: undefined, estimated: undefined, trunkHeadway: undefined, colorHeadway: undefined, rowNoRegular: true } : {};
    return { ...shown, value: { ...shown.value, ...noNumber, isLimited: true, tripCount: few.trips, tripSpan: few.span, tripHours: few.hours }, limitedLabel: few.words, singleLine: true, valueEnd: false, ...(tooFew ? { pieceNumber: undefined } : {}) };
  };
  return { ...row, display: saidTrips };
}

/**
 * CIV-6822 (Strategy, 2026-12-24, under Ryan's CIV-6775 pick, "Say the trips"): a branch that runs only some weekdays says its 1 to 3 trips and
 * their hours, as a destination row does (RTC Québec 236, two buses from 6-9 AM, read "Irregular"). Other one-off branches keep the word, and so
 * does one of several to the same place in `inDirection`: the card draws one row for them, and one's trips aren't all of theirs.
 */
export function spanRowTrips(d: ShapeProperties, period: TimePeriod, inDirection: readonly ShapeProperties[]): TripWords | undefined {
  const place = (x: ShapeProperties) => (x.headsign ?? '').trim().toLowerCase();
  if (!d.partialWeekdayServiceByPeriod || d.withoutTripWords || inDirection.some(o => o !== d && place(o) === place(d))) return undefined;
  return fewOwnTripsWords(d, period);
}

import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../cardTypes';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { runsPartOfItsStretch, shownRouteCard, withHoveredParts } from '../routeCardHoverRows';
import { readCardAtMapStop } from '../routeCardMapStop';
import { ownTripsWords } from '../routeCardRowValue';

// CIV-6914: hovering a chart hour on SEPTA 57 northbound turned the Fern Rock row from "every 61 min" to "every 15 min", the
// Shared stretch's figure. Figures cut from release-mxyshaqh: weekday, measured at stop 17626.
const hours = Object.fromEntries(Array.from({ length: 19 }, (_, i) => [i + 6, 4]));
const keys = Object.keys(hours);
const main = {
  stops: 127, refStop: '17626', trips: 76, departuresByHour: hours,
  hourly: Object.fromEntries(keys.map(h => [h, 15])),
  rows: { longestGap: {}, cadence: { amPeak: 15, midday: 15, pmPeak: 15, evening: 20, late: 30 }, consistent: ['amPeak', 'midday', 'pmPeak', 'evening', 'late'], hourly: Object.fromEntries(keys.map(h => [h, 15])) },
};
const row = (over: Record<string, unknown> = {}) => ({
  headsign: 'Fern Rock', directionId: 0, routeId: '57', routeShortName: '57', stretchRole: 'main', tier: '15',
  headwayByPeriod: { amPeak: 60, midday: 61, evening: 61 }, departuresByHour: Object.fromEntries(keys.map(h => [h, 1])),
  stopOwnDepartures: { 17626: { amPeak: 3, midday: 6, pmPeak: 2, evening: 4, late: 1 } },
  stopOwnPeriodHeadways: { 17626: { amPeak: 60, midday: 61, evening: 61 } },
  stretchMeta: { main, tails: [] }, ...over,
} as unknown as ShapeProperties);

const cardIn = (d: ShapeProperties, period: TimePeriod) => {
  const route = { directions: [readCardAtMapStop(d)], lastStopDirections: [d] };
  const input = {
    directions: route.directions, routeShortName: '57', routeLongName: null, directionGroups: buildDirectionGroups(route, period),
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  };
  const shown = shownRouteCard(route, input);
  // A branch piece's row: the main line's data under another place's name (NJ Transit 1 to Communipaw Ave).
  const piece = { ...shown, groups: shown.groups.map(g => ({ ...g, rows: g.rows.map(r => ({ ...r, borrowedFeature: true as const, label: 'to Elsewhere', feature: { ...r.feature, headsign: 'Elsewhere' } })) })) };
  return { shown: shown.groups[0].rows[0], hovered: withHoveredParts(route, input, shown).groups[0].rows[0], pieceRow: withHoveredParts(route, input, piece).groups[0].rows[0] };
};
const reads = (r: { display: (h: number | null) => { value: { headway?: number; headwayLabel?: string; isLimited: boolean }; limitedLabel?: string } }, hour: number | null) => {
  const { value, limitedLabel } = r.display(hour);
  return value.isLimited ? limitedLabel : value.headwayLabel ?? value.headway;
};

describe('a hovered hour never puts the shared stretch’s figure on a destination row (CIV-6914)', () => {
  const { shown, hovered } = cardIn(row(), 'midday');
  it('leaves the row as it is in the part of the day the card shows', () => {
    expect(reads(shown, 12)).toBe(15); // the stretch's own figure for the hour, as the hour chart reads it
    expect(reads(hovered, null)).toBe(61);
    expect(reads(hovered, 12)).toBe(61);
  });
  it.each([['amPeak', 7], ['pmPeak', 16], ['evening', 20], ['late', 23]] as const)('reads what the card reads with %s chosen', (part, hour) => {
    const there = reads(cardIn(row(), part).shown, null);
    expect(there).toBeDefined();
    expect(reads(hovered, hour)).toBe(there);
  });
  it('keeps the card’s own words, trips and hours included', () => {
    expect(String(reads(hovered, 16))).toMatch(/^\d+ trips? from /);
  });
  it('still reads the hour’s own figure where every bus on the stretch is the row’s', () => {
    const all = row({ stopOwnDepartures: { 17626: { midday: 24 } } });
    expect(runsPartOfItsStretch(readCardAtMapStop(all), 'midday')).toBe(false);
    expect(reads(cardIn(all, 'midday').hovered, 12)).toBe(15);
  });
  it('counts only its own trips in a part of the day whose card has no such row (SEPTA 22 Saturday evening: 1, not the stretch’s 4)', () => {
    const d = readCardAtMapStop(row({ departuresByHour: { 12: 1, 19: 1 }, stopOwnDepartures: { 17626: { midday: 6 } } }));
    expect(ownTripsWords(d, 'evening')).toMatch(/^1 trip from 7/);
    expect(ownTripsWords(readCardAtMapStop(row({ departuresByHour: { 12: 1 }, stopOwnDepartures: { 17626: { midday: 6 } } })), 'evening')).toBe('Irregular');
  });
  it('never reads the chosen part’s words at an hour with no service (NJ Transit 167 at 3 AM read midday’s)', () => {
    expect(reads(hovered, 3)).toBe('Irregular');
  });
  it('gives no count to a row whose data is another row’s', () => {
    const { pieceRow } = cardIn(row(), 'evening');
    for (const hour of [7, 12, 16, 23]) expect(reads(pieceRow, hour)).toBe('Irregular');
  });
});

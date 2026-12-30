import { describe, expect, it } from 'vitest';
import type { ShapeProperties, TimePeriod } from '../cardTypes';
import { buildDirectionGroups } from '../routeCardDirectionGroups';
import { runsPartOfItsStretch, shownRouteCard, withHoveredParts } from '../routeCardHoverRows';
import { keptRow } from '../routeCardKeptRows';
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

const cardIn = (d: ShapeProperties, period: TimePeriod, starts = 1, borrowed = true) => {
  const route = { directions: [readCardAtMapStop(d)], lastStopDirections: [d] };
  const input = {
    directions: route.directions, routeShortName: '57', routeLongName: null, directionGroups: buildDirectionGroups(route, period),
    period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
  };
  const shown = shownRouteCard(route, input);
  // A branch piece's row: the main line's data under another place's name (NJ Transit 1 to Communipaw Ave).
  const piece = { ...shown, groups: shown.groups.map(g => ({ ...g, rows: g.rows.map(r => ({ ...r, borrowedFeature: true as const, label: 'to Elsewhere', feature: { ...r.feature, headsign: 'Elsewhere' } })) })) };
  // The place's own row, then one per place its trips start from, each on the one line's data.
  const from = { ...shown, groups: shown.groups.map(g => ({ ...g, rows: g.rows.flatMap(r => [r, ...Array.from({ length: starts }, (_, i) => ({ ...r, borrowedFeature: borrowed || undefined, label: `from ${i}`, feature: { ...r.feature, routeVariant: `from ${i}`, stretchRole: 'tail' as const, stretchIndex: i } }))]) })) };
  return { fromRows: withHoveredParts(route, input, from).groups[0].rows, shown: shown.groups[0].rows[0], hovered: withHoveredParts(route, input, shown).groups[0].rows[0], pieceRow: withHoveredParts(route, input, piece).groups[0].rows[0] };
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
    expect(String(reads(hovered, 3)).replace(/\u2060/g, '').replace(/\u00a0/g, ' ')).toBe('No trips from 2–6 AM'); // CIV-7057: the direction has no bus then
  });
  describe('rows named from where their trips start (SEPTA 26 Saturday, NJ Transit 1 weekday)', () => {
    // SEPTA 26 Saturday to Pulaski: 1 trip before 6 AM, at Olney Av (16739); One & Olney (30999) has trips from 9 AM only.
    const olney = { refStop: '16739', departuresByHour: { 5: 1, 6: 2, 7: 2 } }, oneAndOlney = { refStop: '30999', departuresByHour: { 9: 1, 10: 1 } };
    const from = (tails: { refStop: string; departuresByHour?: Record<string, number> }[], over: Record<string, unknown> = {}) => cardIn(row({
      departuresByHour: { 5: 1, 6: 2, 7: 2, 9: 1, 10: 1, 12: 2 }, stopOrder: ['1', '16739', '9'], stretchMeta: { main, tails },
      stopOwnDepartures: { 17626: { midday: 4 }, 16739: { overnight: 1, amPeak: 4 } }, stopLoneDepartures: { 30999: [540, 616] }, ...over,
    }), 'midday', tails.length).fromRows.slice(1).map(r => String(reads(r, 5)).replace(/[\u2060\u200b]/g, '').replace(/\u00a0/g, ' '));
    it('counts the trips at each row’s own stop, and says a row has none', () => {
      expect(from([olney, oneAndOlney])).toEqual(['1 trip from 5–6 AM', 'No trips from 2–6 AM']);
    });
    it('gives the part of the day’s hours where the data can’t say which (Journal Square)', () => {
      expect(from([{ refStop: '2886' }], { departuresByHour: { 2: 1, 3: 1, 4: 1 }, stopOwnDepartures: { 17626: { midday: 4 }, 2886: { overnight: 2 } } })).toEqual(['2 trips from 2–6 AM']);
    });
    it('keeps the no-number word where the data can’t say: no count at the stop, or other trips there (NJ Transit 167, Station Plaza)', () => {
      expect(from([{ refStop: '404' }])).toEqual(['Irregular']);
      expect(from([{ ...oneAndOlney, departuresByHour: { 5: 1, 9: 1 } }])).toEqual(['Irregular']);
    });
    it('says none run where the stop has no bus at all in that part, whoever’s it would be (SEPTA 58 Saturday, Neshaminy Mall)', () => {
      expect(from([{ refStop: '23209', departuresByHour: { 9: 2, 22: 1 } }])).toEqual(['No trips from 2–6 AM']);
    });
    it('never adds up to more than the destination’s own trips', () => {
      expect(from([olney, { ...olney, refStop: '7' }], { stopOwnDepartures: { 17626: { midday: 4 }, 16739: { overnight: 1 }, 7: { overnight: 1 } } })).toEqual(['Irregular', 'Irregular']);
    });
    it('never counts one trip on two rows: two stops on one path', () => {
      const own = { departuresByHour: { 4: 2, 5: 2 }, stopOwnDepartures: { 17626: { midday: 4 }, 16739: { overnight: 1 }, 9: { overnight: 1 } } };
      expect(from([olney, { ...olney, refStop: '9' }], own)).toEqual(['Irregular', 'Irregular']);
      expect(from([olney, { ...olney, refStop: '7' }], { ...own, stopOwnDepartures: { 17626: { midday: 4 }, 16739: { overnight: 1 }, 7: { overnight: 1 } } })).toEqual(['1 trip from 5–6 AM', '1 trip from 5–6 AM']);
    });
  });
  it('finds the row in the other card though its name is shorter there, under a row that names the destination (SEPTA 26 Saturday, Olney Av)', () => {
    const tails = [{ stops: 40, refStop: '5', trips: 20, departuresByHour: Object.fromEntries(keys.map(h => [h, 1])), period: { midday: 61, evening: 48 }, rows: { longestGap: {}, cadence: { midday: 61, evening: 48 }, consistent: ['midday', 'evening'], hourly: {} } }];
    const directions = [
      row({ stopOrder: ['1', '9'], stretchMeta: { main, tails } }),
      row({ stopOrder: ['5', '9'], stretchMeta: { main, tails }, routeVariant: 'from Olney', stretchRole: 'tail', stretchIndex: 0, stopOwnDepartures: { 5: { midday: 6, evening: 3 } }, stopOwnPeriodHeadways: { 5: { midday: 61, evening: 48 } } }),
    ].map(readCardAtMapStop);
    const route = { directions };
    const input = (period: TimePeriod) => ({
      directions, routeShortName: '57', routeLongName: null, directionGroups: buildDirectionGroups(route, period),
      period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    });
    const fromRow = (rows: { feature: ShapeProperties }[]) => rows.findIndex(r => r.feature.routeVariant === 'from Olney');
    const shown = shownRouteCard(route, input('midday')), evening = shownRouteCard(route, input('evening')).groups[0].rows;
    const renamed = { ...shown, groups: shown.groups.map(g => ({ ...g, rows: g.rows.map(r => (r.feature.routeVariant ? { ...r, label: 'from Olney to Fern Rock, in full' } : r)) })) };
    const there = reads(evening[fromRow(evening)], null);
    expect(there).toBe(48);
    const rows = withHoveredParts(route, input('midday'), renamed).groups[0].rows;
    expect(reads(rows[fromRow(rows)], 20)).toBe(there);
  });
  it('counts a "from" row at its own stop on its own line’s data too (SEPTA 63 Saturday, Weccacoe Av: 8 at midday, not the destination’s 15)', () => {
    const own = row({
      departuresByHour: { 9: 7, 14: 8, 19: 2, 23: 1 }, stopOwnDepartures: { 17626: { late: 1 }, 30092: { midday: 8 } },
      stretchMeta: { main, tails: [{ refStop: '30092', departuresByHour: { 9: 1, 14: 9 } }] },
    });
    const [, weccacoe] = cardIn(own, 'late', 1, false).fromRows;
    expect(String(reads(weccacoe, 10)).replace(/[\u2060\u200b]/g, '').replace(/\u00a0/g, ' ')).toBe('8 trips from 9 AM–3 PM');
    expect(String(reads(weccacoe, 20))).toMatch(/^No trips from 7/);
  });
  it('never leaves a kept row on the chosen part’s words at another hour (Muni 38 from 48th Ave: no trips at midday, 9 after 11 PM)', () => {
    const d = row({ stopOwnDepartures: { 17626: { amPeak: 12, pmPeak: 16, evening: 16, late: 4 } } }); // every bus on the stretch, but midday's
    const route = { directions: [readCardAtMapStop(d)], lastStopDirections: [d] };
    const input = {
      directions: route.directions, routeShortName: '57', routeLongName: null, directionGroups: buildDirectionGroups(route, 'midday'),
      period: 'midday' as const, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
    };
    const shown = shownRouteCard(route, input), words = 'No trips from 9 AM–3 PM';
    const kept = { ...shown, groups: shown.groups.map(g => ({ ...g, rows: g.rows.map(r => keptRow(r, 'midday', 'Irregular', { words })) })) };
    const [hovered] = withHoveredParts(route, input, kept).groups[0].rows;
    expect(reads(hovered, 12)).toBe(words);
    for (const [part, hour] of [['amPeak', 7], ['late', 23]] as const) expect(reads(hovered, hour)).toBe(reads(cardIn(d, part).shown, null));
  });
  it('gives no count to a row whose data is another row’s', () => {
    const { pieceRow } = cardIn(row(), 'evening');
    for (const hour of [7, 12, 16, 23]) expect(reads(pieceRow, hour)).toBe('Irregular');
  });
});

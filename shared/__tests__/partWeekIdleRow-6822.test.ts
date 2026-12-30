import { describe, expect, it } from 'vitest';
import { cardLinesFor } from '../../mcp/atlasData/cardLines';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import { buildDirectionGroups, spanRowIdle } from '../routeCardDirectionGroups';
import { routeCardNotices } from '../routeCardNotices';
import { cardGroupLines } from '../routeCardRowHelpers';
import { buildRouteCardModel } from '../routeCardRows';
import { routeListDisplay } from '../routeListDisplay';
import avta94 from './fixtures/avta-94-weekday-6822.json';
import vernon41 from './fixtures/vernon-41-weekday-6822.json';

/**
 * CIV-6822 (Atlas-Internal#2046): BC Transit Vernon 41 runs two trips each way on some weekdays, from 8:20 AM to about 3 PM. Its card
 * read "Irregular" at night. Real rows, dry run 51178972547; partialWeekdayLeavesInPeriods is added by hand (the 2:22 PM trip to
 * Salmon Arm still leaves stops after 3 PM).
 */
const rows = vernon41 as unknown as ShapeProperties[];
const plain = (s: string) => s.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
const listed = (period: PeriodKey) => buildDirectionGroups({ directions: rows }, period).flatMap(g => g.span.map(d => d.headsign));
const model = (period: PeriodKey) => buildRouteCardModel({
  directions: rows, routeShortName: '41', routeLongName: null, directionGroups: buildDirectionGroups({ directions: rows }, period),
  period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
});
const notice = (period: PeriodKey) => plain(routeCardNotices({ directions: rows, model: model(period), period, maxHeadway: Infinity, selectedRouteOutOfFilter: false, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false } as never).period?.text ?? '');

describe('a part-week row with no trips in the period', () => {
  it('is no row on the card, which says the route has no trips then', () => {
    expect(listed('evening')).toEqual([]);
    expect(cardLinesFor({ rows } as never, 'evening').flatMap(d => d.lines)).toEqual([]);
    expect(notice('evening')).toBe('This route has no trips from 7–11 PM.');
  });
  it('stays where its trips start, and where one that started earlier still leaves stops', () => {
    expect(listed('midday').sort()).toEqual(['Enderby', 'Salmon Arm']);
    expect(listed('pmPeak')).toEqual(['Salmon Arm']);
    expect(notice('pmPeak')).not.toContain('no trips');
  });
  it('is not contradicted by the line under the title: a school route\'s one trip, 2:44 PM, still leaves stops after 3 PM (SEPTA 409)', () => {
    const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
    const one = { routeId: '409', routeShortName: '409', directionId: 0, day: 'Weekday', tier: 'span', headsign: '409: 84th-Crane', headwayByPeriod: none, departuresByHour: { 14: 1 }, departuresInDay: 1,
      partialWeekdayServiceByPeriod: { amPeak: false, midday: true, pmPeak: false, evening: false, late: false, overnight: false } } as unknown as ShapeProperties;
    const said = (row: ShapeProperties, more: object = {}) => {
      const card = buildRouteCardModel({ directions: [row], routeShortName: '409', routeLongName: null, directionGroups: buildDirectionGroups({ directions: [row] }, 'pmPeak'), period: 'pmPeak', maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      const { period, filter } = routeCardNotices({ directions: [row], model: card, period: 'pmPeak', maxHeadway: Infinity, selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, ...more } as never);
      return plain([period?.text, filter?.text].filter(Boolean).join(' '));
    };
    expect(said(one)).toBe('This route has no trips from 3–7 PM.');
    const leaving = { ...one, partialWeekdayLeavesInPeriods: ['pmPeak'] } as ShapeProperties;
    expect(said(leaving)).toBe('Irregular');
    // A stop's own card can't tell whether that trip has passed the stop.
    expect(said(leaving, { forStopCard: true })).toBe('This route has no trips from 3–7 PM.');
  });
  it('lists the direction whose earlier trip still leaves stops, not the other one with nothing under it (OC Transpo 302, 3-7 PM)', () => {
    const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
    const row = (directionId: number, headsign: string, hour: number, runs: PeriodKey, leaves: PeriodKey) => ({ routeId: '302', routeShortName: '302', directionId, day: 'Weekday', tier: 'span', headsign, headwayByPeriod: none,
      departuresByHour: { [hour]: 1 }, departuresInDay: 1, partialWeekdayLeavesInPeriods: [leaves],
      partialWeekdayServiceByPeriod: { amPeak: false, midday: false, pmPeak: false, evening: false, late: false, overnight: false, [runs]: true } }) as unknown as ShapeProperties;
    const both = [row(0, 'St-Laurent', 8, 'amPeak', 'midday'), row(1, 'Cumberland / Sarsfield / Navan', 14, 'midday', 'pmPeak')];
    const shown = (period: PeriodKey) => buildRouteCardModel({ directions: both, routeShortName: '302', routeLongName: null, directionGroups: buildDirectionGroups({ directions: both }, period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false })
      .groups.filter(g => g.hasVisibleRows).map(g => [g.dirId, g.spanRows.length + g.rows.length]);
    expect(shown('pmPeak')).toEqual([[1, 1]]);
    expect(shown('midday')).toEqual([[0, 1], [1, 1]]);
  });
  // Real rows of the live release; partialWeekdayLeavesInPeriods is added by hand (the 3 PM trip's bus leaves stops before 3).
  it('reads "Irregular" where it had shown its name alone, and the other direction says it has no trips (AVTA 94, 9 AM-3 PM)', () => {
    const own = avta94 as unknown as ShapeProperties[];
    const lines = (period: PeriodKey) => buildRouteCardModel({ directions: own, routeShortName: '94', routeLongName: null, directionGroups: buildDirectionGroups({ directions: own }, period), period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false })
      .groups.flatMap(g => g.rows.map(r => `${r.feature.headsign}: ${plain(r.display(null).limitedLabel ?? '')}`)).sort();
    expect(lines('midday')).toEqual(['Eastside HS: No trips from 9 AM–3 PM', 'Owen Mem Park: Irregular']);
  });
  // Terrace 163, week of December 28, weekday 7-11 PM: an 8:37 PM trip on a path no row shows. The list was blank under a card saying "Irregular".
  it('is blank in a list only where the card says there are no trips', () => {
    const list = (period: PeriodKey) => routeListDisplay(rows, period);
    expect(notice('pmPeak')).not.toContain('no trips');
    expect(list('pmPeak')).toMatchObject({ headway: null, noRegular: true, tripsOnly: true });
    expect(notice('evening')).toContain('no trips');
    expect(list('evening')).toEqual({ headway: null, limited: false });
  });
  it('stays without the flag, or where a stop counts a trip', () => {
    const row = rows[0];
    expect(spanRowIdle(row, 'evening')).toBe(true);
    expect(spanRowIdle({ ...row, partialWeekdayServiceByPeriod: undefined }, 'evening')).toBe(false);
    expect(spanRowIdle({ ...row, stopOwnDepartures: { a: { evening: 1 } } } as ShapeProperties, 'evening')).toBe(false);
    expect(spanRowIdle(row, 'all')).toBe(false);
  });
});

describe('a part-week row with 1 to 3 trips says them', () => {
  const none = { amPeak: null, midday: null, pmPeak: null, evening: null, late: null, overnight: null };
  // RTC Québec 236 in the week of December 28: 6:55 and 8:06 AM to Colline Parlementaire, on two weekdays.
  const rtc = (more: object = {}) => ({ routeId: '236', routeShortName: '236', directionId: 0, day: 'Weekday', tier: 'span', headsign: 'Colline Parlementaire (Sud)', headwayByPeriod: none, departuresByHour: { 6: 1, 8: 1 },
    departuresInDay: 2, partialWeekdayServiceByPeriod: { amPeak: true, midday: false, pmPeak: false, evening: false, late: false, overnight: false }, ...more }) as unknown as ShapeProperties;
  const card = (directions: ShapeProperties[]) => buildRouteCardModel({ directions, routeShortName: '236', routeLongName: null, directionGroups: buildDirectionGroups({ directions }, 'amPeak'), period: 'amPeak',
    maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false }).groups.flatMap((g, i) => cardGroupLines(g, i, 'Irregular')).map(l => `${l.label}: ${plain(l.value)}`);

  it('with their hours, as a destination row does', () => {
    expect(card([rtc()])).toEqual(['to Colline Parlementaire (Sud): 2 trips from 6–9 AM']);
    expect(card([rtc(), rtc({ headsign: 'Lebourgneuf', departuresByHour: { 7: 1 }, departuresInDay: 1 })]).length).toBe(2);
  });
  it('but keeps "Irregular" for 4 or more, for a one-off row that runs every weekday, and where two rows to one place share a line', () => {
    expect(card([rtc({ departuresByHour: { 6: 2, 7: 1, 8: 2 }, departuresInDay: 5 })])).toEqual(['to Colline Parlementaire (Sud): Irregular']);
    expect(card([rtc({ partialWeekdayServiceByPeriod: undefined })])).toEqual(['to Colline Parlementaire (Sud): Irregular']);
    expect(card([rtc(), rtc({ departuresByHour: { 7: 1 }, departuresInDay: 1 })])).toEqual(['to Colline Parlementaire (Sud): Irregular']);
  });
});

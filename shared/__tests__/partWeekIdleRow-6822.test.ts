import { describe, expect, it } from 'vitest';
import { cardLinesFor } from '../../mcp/atlasData/cardLines';
import type { ShapeProperties } from '../cardTypes';
import type { PeriodKey } from '../config';
import { buildDirectionGroups, spanRowIdle } from '../routeCardDirectionGroups';
import { routeCardNotices } from '../routeCardNotices';
import { buildRouteCardModel } from '../routeCardRows';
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
  it('stays without the flag, or where a stop counts a trip', () => {
    const row = rows[0];
    expect(spanRowIdle(row, 'evening')).toBe(true);
    expect(spanRowIdle({ ...row, partialWeekdayServiceByPeriod: undefined }, 'evening')).toBe(false);
    expect(spanRowIdle({ ...row, stopOwnDepartures: { a: { evening: 1 } } } as ShapeProperties, 'evening')).toBe(false);
    expect(spanRowIdle(row, 'all')).toBe(false);
  });
});

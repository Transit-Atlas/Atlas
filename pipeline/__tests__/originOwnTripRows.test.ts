import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clearOriginRowBorrowedPeriods, convergingOriginKeys, originRowWithoutNight, type ConvergingOriginRow } from '../convergingOrigins';
import { originRowStays } from '../../shared/routeCardDirectionGroups';
import { readCardAtMapStop } from '../../shared/routeCardMapStop';
import { PERIOD_KEYS } from '../../shared/rules/periods';
import type { ShapeProperties } from '../../shared/cardTypes';

// SFMTA 38 inbound, weekday (20261201 feed), the row values before CIV-3964: each origin row read every Transit Center trip.
const VA_DEPARTURES = { 6: 1, 7: 3, 8: 3, 9: 4, 10: 3, 11: 3, 12: 3, 13: 3, 14: 4, 15: 3, 16: 4, 17: 4, 18: 4, 19: 2, 20: 3, 21: 1 };
const OWL_DEPARTURES = { 6: 2, 21: 1, 22: 4, 23: 5, 24: 4, 25: 2, 26: 2, 27: 2, 28: 2 };
const row = (routeVariant: string | null, departuresByHour: Record<number, number>, extra: Record<string, unknown> = {}) => ({
  properties: {
    routeShortName: '38', routeId: '38', directionId: 1, headsign: 'Transit Center', routeVariant, departuresByHour,
    departuresInDay: Object.values(departuresByHour).reduce((a, b) => a + b, 0),
    headwayByPeriod: { amPeak: 16, midday: 20, pmPeak: 16, evening: 26, late: 17, overnight: 30 },
    periodCoverageHeadway: { amPeak: 30, midday: 21, pmPeak: 20, evening: 148, late: 30, overnight: 30 },
    maxGapByPeriod: { amPeak: 24, midday: 20, pmPeak: 20, evening: 30, late: 30, overnight: 31 },
    headwayByPeriodSustained: { amPeak: true, midday: true, pmPeak: true, evening: false, late: true, overnight: true },
    nightService: true, nightService30: false, nightService60: true, nightService90: true,
    ...extra,
  } as Record<string, unknown>,
});
const keys = convergingOriginKeys([{ routeShortName: '38', directionId: 1, reason: 'x' }]);

describe('originOwnTripRows (CIV-3964, #2164): a named direction\'s origin rows read only their own trips', () => {
  it('regression: from V.A. Hospital (no trip after 8:30 PM) loses its Late and Overnight figures and its night grade', () => {
    const va = row('from V.A. Hospital', VA_DEPARTURES);
    clearOriginRowBorrowedPeriods([va], keys);
    const p = va.properties as Record<string, Record<string, unknown>> & Record<string, unknown>;
    expect(p.headwayByPeriod).toEqual({ amPeak: 16, midday: 20, pmPeak: 16, evening: 26, late: null, overnight: null });
    expect(p.periodCoverageHeadway.late).toBeNull();
    expect(p.maxGapByPeriod.overnight).toBeNull();
    expect('late' in p.headwayByPeriodSustained).toBe(false);
    expect([p.nightService, p.nightService60, p.nightService90]).toEqual([false, false, false]);
    expect(p.originRowOwnTrips).toBe(true);
    expect(p.originRowStays).toBe(true);
    expect(originRowWithoutNight(p)).toBe(true);
  });

  it('legitimate case: from 48th Ave (all the owl trips) keeps Late and Overnight and its night grade, and loses only the daytime it does not run', () => {
    const owl = row('from 48th Ave & Point Lobos Ave', OWL_DEPARTURES);
    clearOriginRowBorrowedPeriods([owl], keys);
    const p = owl.properties as Record<string, Record<string, unknown>> & Record<string, unknown>;
    expect(p.headwayByPeriod).toEqual({ amPeak: null, midday: null, pmPeak: null, evening: 26, late: 17, overnight: 30 });
    expect(p.nightService60).toBe(true);
    expect(originRowWithoutNight(p)).toBe(false);
  });

  it('a period the pipeline judged too thin at the reading stop (noOwnServiceByPeriod) is cleared too', () => {
    const r = row('from Geary Blvd & 32nd Ave', { 7: 3, 8: 4, 9: 3, 10: 4, 11: 3, 12: 3, 13: 3, 14: 3, 15: 4, 16: 5, 17: 4, 18: 4, 19: 3, 20: 2, 21: 2 }, { noOwnServiceByPeriod: ['evening'] });
    clearOriginRowBorrowedPeriods([r], keys);
    expect((r.properties.headwayByPeriod as Record<string, unknown>).evening).toBeNull();
    expect((r.properties.headwayByPeriod as Record<string, unknown>).midday).toBe(20);
  });

  it('touches nothing outside the named direction: a plain row, the other direction, another route, a stop feature, no setting', () => {
    const others = [
      row(null, VA_DEPARTURES),
      { properties: { ...row('from V.A. Hospital', VA_DEPARTURES).properties, directionId: 0 } },
      { properties: { ...row('from V.A. Hospital', VA_DEPARTURES).properties, routeShortName: '38R', routeId: '38R' } },
      row('from V.A. Hospital', VA_DEPARTURES, { stopId: 's1' }),
    ];
    const before = JSON.stringify(others);
    expect(clearOriginRowBorrowedPeriods(others, keys)).toBe(0);
    expect(JSON.stringify(others)).toBe(before);
    const named = [row('from V.A. Hospital', VA_DEPARTURES)];
    const untouched = JSON.stringify(named);
    expect(clearOriginRowBorrowedPeriods(named, new Set())).toBe(0);
    expect(JSON.stringify(named)).toBe(untouched);
    // A row the setting did not mark (CIV-3808's RIPTA rows included) keeps the card's map-stop reading and row rules.
    const plain = { stretchRole: 'tail', departuresInDay: 10 } as ShapeProperties;
    expect(originRowStays(plain, 'late')).toBe(false);
    expect(originRowWithoutNight(plain as unknown as Record<string, unknown>)).toBe(false);
  });

  it('the card keeps a marked row on every period of a day it runs and reads it from its own trips, not its stretch\'s measuring stop', () => {
    const va = row('from V.A. Hospital', VA_DEPARTURES);
    clearOriginRowBorrowedPeriods([va], keys);
    const p = va.properties as unknown as ShapeProperties;
    for (const period of ['all', ...PERIOD_KEYS] as const) expect(originRowStays(p, period)).toBe(true);
    expect(originRowStays({ ...p, departuresInDay: 0 }, 'late')).toBe(false);
    expect(readCardAtMapStop(p)).toBe(p);
  });

  it('SFMTA names only route 38 direction 1, inbound (agency-only: no CIV-1152 rule change)', () => {
    const config = JSON.parse(readFileSync(new URL('../../config/agencies/sfmta.json', import.meta.url), 'utf8')) as { originOwnTripRows?: ConvergingOriginRow[]; convergingOriginRows?: unknown };
    expect([...convergingOriginKeys(config.originOwnTripRows)]).toEqual(['38::1']);
    expect(config.convergingOriginRows).toBeUndefined();
  });
});

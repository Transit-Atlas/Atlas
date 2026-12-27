// CIV-7449 (Strategy, 2026-12-27): only two kinds of line change on a stop card. The named stops, with their hours as the build of 2026-12-26 saved them.
import { describe, expect, it } from 'vitest';
import type { DayType } from '../dayTypes';
import { buildStopRoutes } from '../stopRoutes';
import { stopRoutePeriodBit } from '../stopRoutePeriods';
import type { PeriodKey } from '../rules/periods';

const DAYS = ['Weekday', 'Saturday', 'Sunday'] as const;
/** The card's words for one route on main (no hours), and now. `trips`: the whole route's by hour. */
function card(routeId: string, day: DayType, period: PeriodKey, stops: Record<string, string[]>, trips?: Record<number, number>) {
  const properties = { routeId, routeShortName: routeId, routeLongName: '', agencySlug: 'x', routeType: 3, day, directionId: 0, headsign: 'Town', stopOrder: ['elsewhere', ...Object.keys(stops)], stopHeadways: {}, headway: null, ...(trips ? { tier: 'span', headwayByPeriod: { [period]: 20 }, routeFilterHeadwayByPeriod: { [period]: null }, routeRunsByPeriod: { [period]: false }, departuresByHour: trips } : { headwayByPeriod: {} }) };
  const words = (hours?: Record<string, Record<string, string[]>>) => buildStopRoutes({
    siblingIdsByAgency: { x: new Set(Object.keys(stops)) }, routesByAgency: { x: new Set([routeId]) }, routePeriodBitsByAgency: { x: new Map([[routeId, [stopRoutePeriodBit(day, period)]]]) },
    leavingByAgency: { x: { hours, stationOf: () => null } }, layers: { x: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties }] } as unknown as GeoJSON.FeatureCollection }, day, period,
  }).map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
  return { main: words(), now: words({ [routeId]: stops }) };
}
/** The hours of a stop with a departure left out of its count in one period, any day. */
const short = (hours: string[], period: PeriodKey) => [...hours, DAYS.reduce((bits, day) => bits | stopRoutePeriodBit(day, period), 0).toString(36)];

describe('a stop card line that changes', () => {
  it('Bainbridge Island, weekday 2-6 AM: "1 trip from 2–3 AM" was a boat that only arrives', () => {
    expect(card('37', 'Weekday', 'overnight', { 3: ['6121111112111111111100011', '721111111211112110110001', '711111111211112110110001'] }, { 26: 1 })).toEqual({ main: ['1 trip from 2–3 AM'], now: ['2 trips from 4–6 AM'] });
  });
  it('one that none of the route\'s buses leaves goes', () => {
    expect(card('125', 'Weekday', 'late', { 103: ['', '', ''] }, { 23: 2 })).toEqual({ main: ['2 trips from 11 PM–12 AM'], now: [] });
  });
});

describe('a stop card line that stays exactly as on main', () => {
  const same = (...args: Parameters<typeof card>) => { const { main, now } = card(...args); expect(main).toHaveLength(1); expect(now).toEqual(main); };
  it('CTA 72 at 867, Saturday 2-6 AM: buses leave on both mornings', () => same('72', 'Saturday', 'overnight', { 867: ['6687667677678887474330034', '634676666766667648551', '64446667666666776723100??'] }));
  it('Milton 6 beside Milton GO, weekday 5-6 AM: one bus can be in the counts of three stops', () => {
    const stops = { MI2169: ['6331222221221222220000002', '', ''], MI2019: ['6331222221221222220000002', '', ''], MI2017: ['6332222122121222221000001', '', ''] };
    same('6', 'Weekday', 'overnight', stops, { 29: 1 });
    same('6', 'Weekday', 'overnight', stops, { 28: 1 });
  });
  it('WestCAT Lynx at 791638, weekday 7-11 PM: four of its five buses have no time there', () => {
    const hours = ['6333211112432110000000003', '', ''];
    same('Lynx', 'Weekday', 'evening', { 791638: short(hours, 'evening') }, { 19: 3, 20: 2 });
    // The hours alone would have said 1 trip.
    expect(card('Lynx', 'Weekday', 'evening', { 791638: hours }, { 19: 3, 20: 2 }).now).not.toEqual(['5 trips from 7–9 PM']);
  });
  it('Coast RTA TL-106 at TL-177, evenings: one bus leaves at 7:00, 8:39 and 9:49 PM', () => {
    for (const day of DAYS) same('TL-106', day, 'evening', { 'TL-177': short(['8102201101101', '8102201101101', '8102201101101'], 'evening') });
  });
  it('Brownsville TL-57 at its own stop, morning and evening', () => {
    const hours = ['611111111112631', '611111111112631', '91111111121'];
    for (const day of ['Weekday', 'Saturday'] as const) for (const period of ['amPeak', 'evening'] as const) {
      same('TL-57', day, period, { 'TL-57': hours });
      same('TL-57', day, period, { 'TL-57': short(hours, period) });
    }
  });
});

// CIV-7449 (Strategy, 2026-12-27): only two kinds of line change on a stop card. The named stops, with their hours as the build of 2026-12-26 saved them.
import { describe, expect, it } from 'vitest';
import type { DayType } from '../dayTypes';
import { buildStopRoutes } from '../stopRoutes';
import { stopRoutePeriodBit } from '../stopRoutePeriods';
import type { PeriodKey } from '../rules/periods';

const DAYS = ['Weekday', 'Saturday', 'Sunday'] as const;
/** The card's words for one route on main (no hours), and now. `trips`: the whole route's by hour. `station`: the saved hours of the station the stops are in. */
function card(routeId: string, day: DayType, period: PeriodKey, stops: Record<string, string[]>, trips?: Record<number, number>, station?: string[]) {
  const properties = { routeId, routeShortName: routeId, routeLongName: '', agencySlug: 'x', routeType: 3, day, directionId: 0, headsign: 'Town', stopOrder: ['elsewhere', ...Object.keys(stops)], stopHeadways: {}, headway: null, ...(trips ? { tier: 'span', headwayByPeriod: { [period]: 20 }, routeFilterHeadwayByPeriod: { [period]: null }, routeRunsByPeriod: { [period]: false }, departuresByHour: trips } : { headwayByPeriod: {} }) };
  const words = (hours?: Record<string, Record<string, string[]>>) => buildStopRoutes({
    siblingIdsByAgency: { x: new Set(Object.keys(stops)) }, routesByAgency: { x: new Set([routeId]) }, routePeriodBitsByAgency: { x: new Map([[routeId, [stopRoutePeriodBit(day, period)]]]) },
    leavingByAgency: { x: { hours, stationOf: () => (station ? 'S' : null) } }, layers: { x: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties }] } as unknown as GeoJSON.FeatureCollection }, day, period,
  }).map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));
  return { main: words(), now: words({ [routeId]: { ...stops, ...(station ? { S: station } : {}) } }) };
}
const same = (...args: Parameters<typeof card>) => { const { main, now } = card(...args); expect(main).toHaveLength(1); expect(now).toEqual(main); };
/** The hours of a stop with a departure left out of its count in one period, any day. */
const short = (hours: string[], period: PeriodKey) => [...hours, DAYS.reduce((bits, day) => bits | stopRoutePeriodBit(day, period), 0).toString(36)];

describe('a stop card line that changes', () => {
  it('Bainbridge Island, weekday 2-6 AM: "1 trip from 2–3 AM" was a boat that only arrives', () => {
    expect(card('37', 'Weekday', 'overnight', { 3: ['6121111112111111111100011', '721111111211112110110001', '711111111211112110110001'] }, { 26: 1 })).toEqual({ main: ['1 trip from 2–3 AM'], now: ['2 trips from 4–6 AM'] });
  });
  it('one that none of the route\'s buses leaves goes', () => {
    expect(card('125', 'Weekday', 'late', { 103: ['', '', ''] }, { 23: 2 })).toEqual({ main: ['2 trips from 11 PM–12 AM'], now: [] });
  });
  it('WestCAT Lynx at 791638, weekday 7-11 PM: the 7:00 PM bus is the one people can board; the four others the file has are signed "Out of Service"', () => {
    expect(card('Lynx', 'Weekday', 'evening', { 791638: ['6333211112432110000000003', '', ''] }, { 19: 3, 20: 2 })).toEqual({ main: ['5 trips from 7–9 PM'], now: ['1 trip from 7–8 PM'] });
  });
});

// CIV-7591 (Strategy, 2026-12-30): a route-only line that stays because a bus leaves on another night never names an hour when none leaves.
describe('a line none of whose buses leaves that night, where one does on another night', () => {
  /** HART 800 at 6698: the 11:05 PM on Sunday ends there, and on Saturday four leave from midnight to 1 AM. */
  const saturdayOnly = ['', 'o4', ''];
  it('reads "Irregular", not the whole route\'s "1 trip from 11 PM–12 AM"', () => {
    const { main, now } = card('800', 'Sunday', 'late', { 6698: saturdayOnly }, { 23: 1 });
    expect(main).toEqual(['1 trip from 11 PM–12 AM']);
    expect(now).toEqual(['Irregular']);
  });
  it('keeps its words where the hours leave a departure out', () => {
    expect(card('800', 'Sunday', 'late', { 6698: short(saturdayOnly, 'late') }, { 23: 1 }).now).toEqual(['1 trip from 11 PM–12 AM']);
  });
  it('keeps them where they name an hour one may leave in: after midnight, the night before\'s bus', () => same('800', 'Sunday', 'late', { 6698: saturdayOnly }, { 24: 1 }));
});

describe('a stop card line that stays exactly as on main', () => {
  it('CTA 72 at 867, Saturday 2-6 AM: buses leave on both mornings', () => same('72', 'Saturday', 'overnight', { 867: ['6687667677678887474330034', '634676666766667648551', '64446667666666776723100??'] }));
  it('Milton 6 beside Milton GO, weekday 5-6 AM: one bus can be in the counts of three stops', () => {
    const stops = { MI2169: ['6331222221221222220000002', '', ''], MI2019: ['6331222221221222220000002', '', ''], MI2017: ['6332222122121222221000001', '', ''] };
    same('6', 'Weekday', 'overnight', stops, { 29: 1 });
    same('6', 'Weekday', 'overnight', stops, { 28: 1 });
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

// CIV-7878 (Strategy, 2026-12-28), one route at a station's two platforms, like TriMet 100, MBTA D and RTD Denver E: with a station's count to give, only where both platforms' hours are the same morning's.
describe('a station whose platforms are counted on different mornings', () => {
  const night = (day: DayType) => stopRoutePeriodBit(day, 'overnight').toString(36);
  const at = (day: DayType, east: string, west: string, mark: [string?, string?] = []) => {
    const hours = (text: string, m?: string) => [...DAYS.map(d => (d === day ? text : '')), ...(m ? ['0', m] : [])];
    return card('100', day, 'overnight', { east: hours(east, mark[0]), west: hours(west, mark[1]) }, { 26: 1 }, hours('r121'));
  };
  it.each(['Saturday', 'Sunday'] as const)('%s: gives no number and keeps the words', day => {
    const { main, now } = at(day, 's11', 'r11', [`0.${night(day)}`, `${night(day)}.0`]);
    expect(main).toEqual(['1 trip from 2–3 AM']);
    expect(now).toEqual(main);
  });
  it('legitimate: one morning at both platforms still gives the number, marked or not', () => {
    for (const mark of [[], [`0.${night('Sunday')}`, `0.${night('Sunday')}`], [`0.${night('Sunday')}`]] as Array<[string?, string?]>) expect(at('Sunday', 's11', 'r11', mark).now).toEqual(['4 trips from 3–6 AM']);
  });
  it('legitimate: a mark for another day changes nothing', () => {
    expect(at('Sunday', 's11', 'r11', [`0.${night('Saturday')}`, `${night('Saturday')}.0`]).now).toEqual(['4 trips from 3–6 AM']);
  });
});

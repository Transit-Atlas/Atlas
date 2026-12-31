import { describe, expect, it } from 'vitest';
import type { ShapeProperties } from '../cardTypes';
import { buildStopRoutes } from '../stopRoutes';
import { busesComeAndNoneLeave, countLeavesOneOut, leavingHoursIn, leavingHoursText, MOST_IN_AN_HOUR, routeLeavesIn, serviceHourOf, type LeavingHoursByStop } from '../leavingHours';
import { hoursNamedIn } from '../keptRowWords';
import { stopRunsOnlyText } from '../noticeCopy';
import { formatPeriodRangeLong } from '../config';
import { stopRoutePeriodBit } from '../stopRoutePeriods';

const at = (...times: string[]) => times.map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });

describe('the text for the buses leaving in each hour (CIV-7449)', () => {
  it('gives the buses in each hour of a part of the day', () => {
    const text = leavingHoursText(at('4:45', '5:20', '6:20', '13:10', '13:40'));
    expect(leavingHoursIn(text, 'overnight')).toEqual({ 28: 1, 29: 1 });
    expect(leavingHoursIn(text, 'amPeak')).toEqual({ 6: 1 });
    expect(leavingHoursIn(text, 'midday')).toEqual({ 13: 2 });
  });
  it('puts 2:30 and 26:30 in the same 2 AM hour, and 24:10 in midnight', () => {
    expect([serviceHourOf(150), serviceHourOf(1590), serviceHourOf(1450)]).toEqual([26, 26, 24]);
  });
  it('keeps a real zero apart from what is not known', () => {
    expect(leavingHoursText([])).toBe('');
    expect(leavingHoursIn('', 'midday')).toEqual({});
    expect(leavingHoursIn(undefined, 'midday')).toBeNull();
    const text = leavingHoursText(at('7:00'), [9]);
    expect(leavingHoursIn(text, 'midday')).toBeNull();
    expect(leavingHoursIn(text, 'amPeak')).toEqual({ 7: 1 });
  });
  it('never gives an hour too full to count as a number of trips', () => {
    expect(leavingHoursIn(leavingHoursText(Array(MOST_IN_AN_HOUR + 9).fill(420)), 'amPeak')).toBeNull();
    expect(leavingHoursIn(leavingHoursText(Array(MOST_IN_AN_HOUR - 1).fill(420)), 'amPeak')).toEqual({ 7: MOST_IN_AN_HOUR - 1 });
  });
});

describe('routeLeavesIn', () => {
  const day = (...times: string[]) => { const text = leavingHoursText(at(...times)); return [text, text, text]; };
  const stations: Record<string, string> = { a: 'st', b: 'st', c: 'st' };
  const read = (saved: LeavingHoursByStop | undefined, stops: string[], routeIds = ['r']) => routeLeavesIn(saved, routeIds, stops, id => stations[id], 'Weekday', 'amPeak');
  it('counts a bus calling at two bays of a station once, and only the bays the card covers', () => {
    const saved = { r: { st: day('7:05', '7:35', '8:05'), a: day('7:04', '7:34'), b: day('7:05'), c: day('8:05') } };
    expect(read(saved, ['a', 'b'])).toEqual({ 7: 2 });
    expect(read(saved, ['a'])).toEqual({ 7: 2 });
    expect(read(saved, ['st', 'a', 'b', 'c'])).toEqual({ 7: 2, 8: 1 });
  });
  it('leaves out a stop the route does not call at, and adds a line\'s route ids', () => {
    expect(read({ r: { a: day('7:04') }, s: { b: day('7:20') } }, ['a', 'b'], ['r', 's'])).toEqual({ 7: 2 });
  });
  it('is not known without data for a route or its stops', () => {
    expect(read(undefined, ['a'])).toBeNull();
    expect(read({}, ['a'])).toBeNull();
    expect(read({ r: { z: day('7:00') } }, ['a'])).toBeNull();
    expect(read({ r: { a: day('7:00') } }, ['a'], ['r', 'missing'])).toBeNull();
  });
});

// Washington State Ferries, Seattle to Bainbridge Island (route 37): the whole line's sailings were given at both ends.
describe('a stop card line with no figure (CIV-7449)', () => {
  const BAINBRIDGE = '3', SEATTLE = '7';
  const row = (directionId: number, headsign: string, stopOrder: string[]) => ({
    type: 'Feature', geometry: null,
    properties: { routeId: '37', routeShortName: 'Seattle - Bainbridge Island', routeLongName: '', agencyName: 'Washington State Ferries', agencySlug: 'wsf', routeType: 4, directionId, headsign, stopOrder, stopHeadways: {}, headway: null, tier: 'span', headwayByPeriod: { overnight: 20 }, routeFilterHeadwayByPeriod: { overnight: null }, routeRunsByPeriod: { overnight: false }, departuresByHour: { 2: 1, 4: 1, 5: 2 } } as unknown as ShapeProperties,
  });
  const saved: LeavingHoursByStop = { 37: {
    [BAINBRIDGE]: [leavingHoursText(at('4:45', '5:20', '6:20')), leavingHoursText(at('5:20', '6:20')), leavingHoursText(at('5:20', '6:20'))],
    [SEATTLE]: [leavingHoursText(at('5:30', '6:10')), leavingHoursText(at('26:10', '6:10')), leavingHoursText(at('26:10', '6:10'))],
  } };
  const words = (stopId: string, day: 'Weekday' | 'Saturday' | 'Sunday', hours: LeavingHoursByStop | null = saved) => buildStopRoutes({
    siblingIdsByAgency: { wsf: new Set([stopId]) }, routesByAgency: { wsf: new Set(['37']) },
    routePeriodBitsByAgency: { wsf: new Map([['37', [stopRoutePeriodBit(day, 'overnight')]]]) },
    leavingByAgency: { wsf: { hours: hours ?? undefined, stationOf: () => null } },
    layers: { wsf: { type: 'FeatureCollection', features: [row(0, 'Bainbridge Island', [SEATTLE, BAINBRIDGE]), row(1, 'Seattle', [BAINBRIDGE, SEATTLE])].map(f => ({ ...f, properties: { ...f.properties, day } })) } as unknown as GeoJSON.FeatureCollection },
    day, period: 'overnight',
  }).map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '));

  // On main every card says the whole line's: "Runs only from 2–3 AM and 4–6 AM".
  it('gives the sailings that leave an end where the words name an hour when none do', () => {
    expect(words(BAINBRIDGE, 'Weekday', null)).toEqual(['Runs only from 2–3 AM and 4–6 AM']);
    expect(words(BAINBRIDGE, 'Weekday')).toEqual(['2 trips from 4–6 AM']);
    expect(words(SEATTLE, 'Weekday')).toEqual(['1 trip from 5–6 AM']);
    for (const day of ['Saturday', 'Sunday'] as const) {
      expect(words(BAINBRIDGE, day)).toEqual(['1 trip from 5–6 AM']);
      expect(words(SEATTLE, day)).toEqual(['1 trip from 2–3 AM']);
    }
  });
  it('has no line where the timetable shows none leave', () => {
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: ['', '', ''] } })).toEqual([]);
  });
  // Strategy, 2026-12-26: "Never drop or change a line because the data is missing."
  it('keeps the route card\'s words where this stop\'s hours are not known', () => {
    const before = words(BAINBRIDGE, 'Weekday', null);
    expect(before).toHaveLength(1);
    expect(words(BAINBRIDGE, 'Weekday', {})).toEqual(before);
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: [leavingHoursText([], [26]), '', ''] } })).toEqual(before);
  });
  it('keeps the route card\'s words, whole route\'s count and all, where a bus leaves in every hour they name', () => {
    const before = words(BAINBRIDGE, 'Weekday', null);
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: [leavingHoursText(at('2:10', '4:45', '5:20')), '', ''] } })).toEqual(before);
    // 3-4 AM too, which they don't name: the stop's own trips and hours (CIV-7802).
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: [leavingHoursText(at('2:10', '3:10', '4:45', '5:20')), '', ''] } })).toEqual(['4 trips from 2–6 AM']);
  });
  it('keeps them where the count leaves out a departure the timetable has', () => {
    const before = words(BAINBRIDGE, 'Weekday', null), hours = saved[37][BAINBRIDGE];
    const night = stopRoutePeriodBit('Weekday', 'overnight').toString(36), midday = stopRoutePeriodBit('Weekday', 'midday').toString(36);
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: [...hours, night] } })).toEqual(before);
    expect(words(BAINBRIDGE, 'Weekday', { 37: { [BAINBRIDGE]: [...hours, midday] } })).toEqual(['2 trips from 4–6 AM']);
  });
  it('after midnight, only the buses that belong to the day picked decide whether an hour is empty (CIV-7827)', () => {
    const night = (sunday: string) => words(BAINBRIDGE, 'Saturday', { 37: { [BAINBRIDGE]: ['', leavingHoursText(at('4:45', '5:20')), sunday] } });
    expect(night('')).toEqual(['2 trips from 4–6 AM']);
    expect(night(leavingHoursText(at('2:10')))).toEqual(['2 trips from 4–6 AM']);
    expect(night(leavingHoursText([], [26]))).toEqual(['2 trips from 4–6 AM']);
  });
});

describe('the hours that trip words name (CIV-7449)', () => {
  it('reads back every run of hours the words can give, and none from "Irregular"', () => {
    for (const [start, end] of [[6, 7], [6, 9], [8, 9]]) expect(hoursNamedIn(stopRunsOnlyText(formatPeriodRangeLong(start, end), 2), 'amPeak')).toEqual(Array.from({ length: end - start }, (_, i) => start + i));
    expect(hoursNamedIn('3 trips from 9–10 AM, 11 AM–12 PM and 1–3 PM', 'midday')).toEqual([9, 11, 13, 14]);
    expect(hoursNamedIn('Runs only from 11 PM–1 AM', 'late')).toEqual([23, 24]);
    expect(hoursNamedIn('Irregular', 'midday')).toEqual([]);
    expect(hoursNamedIn('2 trips from noon on', 'midday')).toEqual([]);
  });
});

describe('a count that leaves out a departure (CIV-7449)', () => {
  const saved = (day: 'Weekday' | 'Sunday', period: 'late' | 'midday') => ({ r: { s: ['', '', '', stopRoutePeriodBit(day, period).toString(36)] } });
  it('is one on that day, in that period', () => {
    expect(countLeavesOneOut(saved('Weekday', 'midday'), ['r'], ['s'], 'Weekday', 'midday')).toBe(true);
    expect(countLeavesOneOut(saved('Weekday', 'midday'), ['r'], ['s'], 'Sunday', 'midday')).toBe(false);
    expect(countLeavesOneOut(saved('Sunday', 'late'), ['r'], ['s'], 'Sunday', 'late')).toBe(true);
    expect(countLeavesOneOut(saved('Sunday', 'late'), ['r'], ['s'], 'Saturday', 'late')).toBe(false);
    expect(countLeavesOneOut({ r: { s: ['', '', ''] } }, ['r'], ['s'], 'Weekday', 'midday')).toBe(false);
  });
});

// TTC 52, Saturday 2-6 AM: the route has 3 trips from 2-3 AM, and one bus leaves stop 5417, at 2:10. The words name no empty hour, so they stay as they were (Strategy, 2026-12-27).
describe('a line that lists its route once, at a stop fewer of its buses serve (CIV-7060)', () => {
  const HEAD = { routeId: '52', routeShortName: '52', routeLongName: 'Lawrence West', agencySlug: 'ttc', day: 'Saturday', directionId: 0, headsign: 'Westwood', routeType: 3, stopOrder: ['1', '5417'], tier: 'span', headwayByPeriod: { overnight: 20 }, routeFilterHeadwayByPeriod: { overnight: null }, routeRunsByPeriod: { overnight: false } };
  const said = (hours: LeavingHoursByStop | undefined, routeIds = ['52']) => buildStopRoutes({
    siblingIdsByAgency: { ttc: new Set(['5417']) }, routesByAgency: { ttc: new Set(routeIds) },
    routePeriodBitsByAgency: { ttc: new Map([['52', [stopRoutePeriodBit('Saturday', 'overnight')]]]) },
    leavingByAgency: { ttc: { hours, stationOf: () => null } },
    layers: { ttc: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { ...HEAD, departuresByHour: { 26: 3 } } }] } as unknown as GeoJSON.FeatureCollection },
    day: 'Saturday', period: 'overnight',
  }).map(r => ({ text: r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '), own: r.noNumber?.own }));

  it('keeps the route\'s words where its bus leaves in the hour they name', () => {
    expect(said({ 52: { 5417: ['', leavingHoursText(at('26:10')), ''] } })).toEqual([{ text: '3 trips from 2–3 AM', own: undefined }]);
  });
  it('counts the stop\'s own bus where it leaves in another', () => {
    expect(said({ 52: { 5417: ['', leavingHoursText(at('27:10')), ''] } })).toEqual([{ text: '1 trip from 3–4 AM', own: 1 }]);
  });
  it('keeps today\'s words where the stop\'s own buses are not known', () => {
    expect(said({})).toEqual([{ text: '3 trips from 2–3 AM', own: undefined }]);
    expect(said({ 52: { 5417: ['', leavingHoursText([], [26]), ''] } })).toEqual([{ text: '3 trips from 2–3 AM', own: undefined }]);
  });
  // Chapel Hill F at Fountain Ridge: route id 6050 ends there, and 6154, which leaves, has no line in the agency's file to name it.
  it('keeps a line none of whose buses leave where one leaves on a route the file cannot name', () => {
    const none = { 52: { 5417: ['', '', ''] } } as LeavingHoursByStop;
    expect(said({ ...none, '52x': { 5417: ['', leavingHoursText(at('26:10')), ''] } }, ['52', '52x'])).toEqual([{ text: '3 trips from 2–3 AM', own: undefined }]);
    expect(said({ ...none, '52x': { 5417: ['', '', ''] } }, ['52', '52x'])).toEqual([]);
    expect(said(none)).toEqual([]);
  });
  it('legitimate: keeps today\'s words on a file built before the hours', () => {
    expect(said(undefined)).toEqual([{ text: '3 trips from 2–3 AM', own: undefined }]);
  });
});

describe('a card left with no lines (CIV-7449)', () => {
  const late = stopRoutePeriodBit('Weekday', 'overnight');
  const says = (hours: string | undefined, bits: Array<number | undefined> = [late], period: 'overnight' | 'midday' = 'overnight') => busesComeAndNoneLeave(
    { wsf: new Map([['37', bits]]) },
    { wsf: { hours: hours === undefined ? undefined : { 37: { 3: [hours, '', ''] } }, stationOf: () => null } }, { wsf: ['3'] }, 'Weekday', period,
  );
  it('says none pick up where buses come and none leave, never that none stop', () => {
    expect(says('')).toBe(true);
    expect(says('', [undefined, late])).toBe(true);
  });
  it('says nothing new where one leaves, none come, or it is not known', () => {
    expect(says(leavingHoursText([28 * 60 + 10]))).toBe(false);
    expect(says(leavingHoursText([], [28]))).toBe(false);
    expect(says(undefined)).toBe(false);
    expect(says('', [late], 'midday')).toBe(false);
    expect(says('', [undefined])).toBe(false);
  });
  // Chapel Hill F at Fountain Ridge, weekday 6-9 AM: one of its two route ids ends there, and the other leaves at 7:20 and 8:20.
  it('never says it where another route has a bus leaving, or one that is not known', () => {
    const morning = stopRoutePeriodBit('Weekday', 'amPeak');
    const card = (other: string, bits = morning) => busesComeAndNoneLeave(
      { ch: new Map([['6050', [morning]], ['6154', [bits]]]) }, { ch: { hours: { 6050: { 1: ['', '', ''] }, 6154: { 1: [other, '', ''] } }, stationOf: () => null } }, { ch: ['1'] }, 'Weekday', 'amPeak',
    );
    expect(card(leavingHoursText([440, 500]))).toBe(false);
    expect(card(leavingHoursText([440, 500]), 0)).toBe(false);
    expect(card(leavingHoursText([], [7]))).toBe(false);
    expect(card('')).toBe(true);
  });
  it('after midnight, needs both mornings empty: before it, only its own hours', () => {
    const evening = stopRoutePeriodBit('Saturday', 'evening'), card = (sunday: string, period: 'evening' | 'late', bits = evening | stopRoutePeriodBit('Saturday', 'late')) => busesComeAndNoneLeave(
      { x: new Map([['1', [bits]]]) }, { x: { hours: { 1: { s: ['', '', sunday] } }, stationOf: () => null } }, { x: ['s'] }, 'Saturday', period,
    );
    expect(card(leavingHoursText(at('0:30')), 'evening')).toBe(true);
    expect(card(leavingHoursText(at('0:30')), 'late')).toBe(false);
    // Sunday's own 11 PM bus is a day away.
    expect(card(leavingHoursText(at('23:30')), 'late')).toBe(true);
  });
});

// Strategy, 2026-12-27: after midnight a card has no lines only where both mornings, the day's own and the one after it, are known to have no bus leaving. Hours as saved on 2026-12-27.
describe('a card after midnight whose day has no buses of its own saved (CIV-7449)', () => {
  type Day = 'Weekday' | 'Saturday' | 'Sunday';
  const card = (hours: LeavingHoursByStop, stop: string, day: Day, period: 'late' | 'overnight', routes = Object.keys(hours), bits = stopRoutePeriodBit(day, period)) => {
    const byRoute = new Map(routes.map(r => [r, [bits]]));
    const leavingByAgency = { a: { hours, stationOf: () => null } }, stops = { a: new Set([stop]) };
    const lines = buildStopRoutes({
      siblingIdsByAgency: stops, routesByAgency: { a: new Set(routes) }, routePeriodBitsByAgency: { a: byRoute }, leavingByAgency, day, period,
      layers: { a: { type: 'FeatureCollection', features: routes.map(r => ({ type: 'Feature', geometry: null, properties: { routeId: r, routeShortName: r, routeLongName: '', agencySlug: 'a', day, directionId: 0, headsign: 'Town', routeType: 3, stopOrder: ['elsewhere', stop], stopHeadways: {} } })) } as unknown as GeoJSON.FeatureCollection },
    }).map(r => r.noNumber?.text);
    return { lines, noPickups: busesComeAndNoneLeave({ a: byRoute }, leavingByAgency, stops, day, period) };
  };
  const onMain = { lines: ['Irregular'], noPickups: false }, noneLeave = { lines: [], noPickups: true };
  const CTA_72 = ['6687667677678887474330034', '634676666766667648551', '64446667666666776723100??'];

  it('CTA 72 on North Ave (867), Saturday 2-6 AM, keeps its line: buses leave at 4:19 on Saturday and 4:26 on Sunday', () => {
    expect(card({ 72: { 867: CTA_72 } }, '867', 'Saturday', 'overnight')).toEqual(onMain);
    // Either morning is enough: Sunday's hours not known, then Friday night's buses.
    expect(card({ 72: { 867: ['', CTA_72[1], CTA_72[2]] } }, '867', 'Saturday', 'overnight')).toEqual(onMain);
    expect(card({ 72: { 867: [CTA_72[0], CTA_72[1], ''] } }, '867', 'Saturday', 'overnight')).toEqual(onMain);
  });
  it('Ontario Northland at Thunder Bay (507), Saturday 11 PM-2 AM, keeps its line: the 12:30 AM bus is saved as Sunday\'s', () => {
    expect(card({ 602: { 507: ['o1', '', 'o?'] } }, '507', 'Saturday', 'late')).toEqual(onMain);
  });
  it('Brampton 18 (00006080), Saturday 2-6 AM, keeps its line: buses leave on both mornings', () => {
    expect(card({ 18: { '00006080': ['6666534334566665543333016', '633333443333324333221', '611232232212223212210001'] } }, '00006080', 'Saturday', 'overnight')).toEqual(onMain);
  });
  it('a Sunday card keeps its line where a bus leaves only on Monday morning', () => {
    expect(card({ 1: { s: [leavingHoursText(at('4:30')), '', ''] } }, 's', 'Sunday', 'overnight')).toEqual(onMain);
    expect(card({ 1: { s: [leavingHoursText([], [28]), '', ''] } }, 's', 'Sunday', 'overnight')).toEqual(onMain);
  });
  // King County 4 and 13 at 3rd Ave W & W Cremona: the 4's 4:30-5:30 AM buses on Sunday's list are Saturday night's, and the 13 ends there.
  it('keeps the 4\'s line and drops the 13\'s, whose buses end there on both mornings', () => {
    const hours = { 4: { 41255: ['6453444444544352222310004', '62222222222222222222100??', '632222222222222222221'] }, 13: { 41255: ['6243222222244421212110001', '622222222222223211111', '61112222222222322212'] } };
    expect(card({ ...hours, 13: { 41255: ['6243222222244421212110', '622222222222223211111', '61112222222222322212'] } }, '41255', 'Sunday', 'overnight')).toEqual({ lines: ['Irregular'], noPickups: false });
  });
  // CTA 111 at 95th, Sunday 2-6 AM: the 5:03 AM bus on Monday is saved as a weekday's, and the card has another route's line.
  it('keeps a route\'s line on a card with other lines too', () => {
    const hours = { 111: { 30088: ['6454444444435443331000003', '6334334444343343231000002', '6223234333434333331'] }, 119: { 30088: ['6111111111111111110000001', '6111111111111111110000001', '6111111111111111110000001'] } };
    expect(card(hours, '30088', 'Sunday', 'overnight').lines).toEqual(['Irregular', 'Irregular']);
    expect(card({ ...hours, 111: { 30088: ['6454', '6334', '6223'] } }, '30088', 'Sunday', 'overnight').lines).toHaveLength(1);
  });
  it('legitimate: says none pick up where no bus leaves on either morning', () => {
    for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) for (const period of ['late', 'overnight'] as const) {
      expect(card({ 1: { s: ['', '', ''] } }, 's', day, period)).toEqual(noneLeave);
      expect(card({ 1: { s: ['622222222222222222', '622222222222222222', '622222222222222222'] } }, 's', day, period)).toEqual(noneLeave);
    }
  });
  it('legitimate: a weekday card is not held by a weekend night', () => {
    expect(card({ 1: { s: ['', leavingHoursText(at('4:30')), ''] } }, 's', 'Weekday', 'overnight')).toEqual(noneLeave);
  });
});

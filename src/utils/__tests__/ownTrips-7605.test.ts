import { describe, expect, it } from 'vitest';
import { buildStopRoutes } from '../../../shared/stopRoutes';
import { stopCardLineText, stopRouteLines } from '../../../shared/stopCardLines';
import { offPaceTripWords } from '../../../shared/stopRowStages';
import type { ShapeProperties } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';

// CIV-7605 (Strategy, 2026-12-31): once a change of pace is left out, each destination's line counts only its own buses, and a bus whose destination
// has no line is on the Shared stretch line. Every time below is from the agency's timetable, week of December 28, 2026.
const times = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
type Row = { headsign: string; buses: string; none?: true; uncounted?: true; lone?: string; every?: number; loneAt?: Record<string, number[]> };
const card = (route: string, period: PeriodKey, rows: Row[], extra: Array<{ sign: string; buses: string }> = [], more: { stops?: string[]; pace?: boolean } = {}) => {
  const { stops = ['S'], pace: leftOut = true } = more, pace = { from: 1, every: 1, before: 2 };
  const all = [...rows.filter(r => !r.none).map(r => ({ sign: r.headsign, buses: r.buses })), ...extra], every = all.flatMap(r => times(r.buses)).sort((a, b) => a - b);
  const shared = { at: [every[0], every[every.length - 1], every.length], signs: all.map(r => r.sign).sort() };
  const features = rows.map(({ headsign, buses, lone, every: wait = 30, loneAt, none, uncounted }, i) => {
    const own = times(buses), trips = [own[0], own[own.length - 1], own.length];
    return {
      type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
      properties: {
        routeId: route, shortName: route, directionId: 0, day: 'Weekday', headsign, stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i], headwayByPeriod: { [period]: wait }, headway: wait,
        rowPeriodEdge: { [period]: pace }, stopHeadways: Object.fromEntries(stops.map(s => [s, wait])), stopPeriodHeadways: { S: { [period]: wait } }, departuresByHour: Object.fromEntries(own.map(t => [Math.floor(t / 60), 1])),
        stopOwnDepartures: none ? undefined : { S: { [period]: own.length } }, stopOwnPeriodHeadways: { S: { [period]: wait } }, stopLoneDepartures: loneAt ?? (lone ? { S: times(lone) } : undefined),
        stopPeriodEdges: { S: {
          ...(leftOut ? { offPace: { [period]: [{ ...pace, late: true }] }, offPaceWaits: { [period]: [200, 200] } } : {}), sharedTrips: { [period]: shared },
          ...(uncounted ? {} : { offPaceTrips: { [period]: none ? [0, 0, 0] : trips } }),
        } },
      } as unknown as ShapeProperties,
    };
  });
  const [r] = buildStopRoutes({
    siblingIdsByAgency: { x: new Set(stops) }, routesByAgency: { x: new Set([route]) }, layers: { x: { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period,
  });
  return Object.fromEntries(stopRouteLines({ branches: r.branches, shortName: r.shortName, longName: r.longName, period }).map(l => [
    l.kind === 'shared' ? 'Shared stretch' : l.branch?.headsign ?? '', stopCardLineText(l).replace(/\u2060/g, '').replace(/\u00a0/g, ' ')]));
};

const S96 = { headsign: 'W Shore Plaza', buses: '16:16 16:46 16:47 17:26 17:27 17:46 18:01 18:15 18:31 18:45', lone: '17:07' };

describe('a line\'s trips count only its own destination\'s buses', () => {
  it('Staten Island S96 at 200310: 10 go to West Shore Plaza, and the 5:07 to Teleport is on the Shared stretch line', () => {
    expect(card('S96', 'pmPeak', [S96], [{ sign: 'Teleport', buses: '17:07' }])).toEqual({ 'Shared stretch': '11 trips from 4–7 PM', 'W Shore Plaza': '10 trips from 4–7 PM' });
  });
  it('Fredericton 11S at 2001: 5 go to Prospect, and the 6:15 to Kings Place is on the Shared stretch line', () => {
    expect(card('11S', 'pmPeak', [{ headsign: 'Prospect', buses: '15:45 16:45 17:15 17:45 18:45', lone: '18:15' }], [{ sign: 'Kings Place', buses: '18:15' }]))
      .toEqual({ 'Shared stretch': '6 trips from 3–7 PM', Prospect: '5 trips from 3–7 PM' });
  });
  it('CTA 9 at 6063: 9 go to Vincennes, where the stop\'s own count is the same and two lone trips go to Ashland & 95th', () => {
    const own = times('13:20 13:30 13:39 13:49 13:58 14:18 14:37 14:47 14:57'), at = (edges: object) => offPaceTripWords({ stopPeriodEdges: { S: edges }, departuresByHour: { 13: 5, 14: 4 } } as unknown as ShapeProperties, 'S', 'midday', new Map([['S', times('14:08 14:28')]]), () => null)?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
    expect(at({ midday: [own[0], own[8], 9] })).toBe('9 trips from 1–3 PM');
    expect(at({ midday: [own[0], own[8], 11], offPaceTrips: { midday: [own[0], own[8], 9] } })).toBe('9 trips from 1–3 PM');
  });
  it('adds a lone trip that leaves only from another of the card\'s stops, once', () => {
    const at = (loneAt: Record<string, number[]>) => card('S96', 'pmPeak', [{ ...S96, loneAt }], [], { stops: ['S', 'T'] })['W Shore Plaza'];
    expect(at({ T: [930] })).toBe('11 trips from 3–7 PM');
    expect(at({ S: [1027], T: [1028] })).toBe('10 trips from 4–7 PM');
  });
});

describe('a bus with no line', () => {
  const rows = [{ headsign: 'Dumont', buses: '20:15 21:13 21:48 22:18 22:48' }, { headsign: 'Harrington Park', buses: '20:35 20:55 21:33 22:03' }, { headsign: 'New Milford', buses: '20:44 21:42 22:43' }];
  const queenAnne = { sign: 'Dumont Queen Anne Rd', buses: '19:38 20:08' };
  it('NJ Transit 167 at 1393, weekday evening: the 7:38 and 8:08 by Queen Anne Rd are on the Shared stretch line', () => {
    expect(card('167', 'evening', rows, [queenAnne])).toEqual({
      'Shared stretch': '14 trips from 7–11 PM', Dumont: '5 trips from 8–11 PM', 'Harrington Park': '4 trips from 8–11 PM', 'New Milford': '3 trips from 8–11 PM',
    });
  });
  it('adds no line where every bus has one', () => {
    expect(card('167', 'evening', rows)['Shared stretch']).toBeUndefined();
  });
  it('adds none where no words were left out', () => {
    expect(card('167', 'evening', rows, [queenAnne], { pace: false })['Shared stretch'] ?? '').not.toMatch(/trips/);
  });
});

describe('a line with none of its own buses at the stop', () => {
  // `buses` here is what the row's other stops have: at 2355 the last of its 11 leaves at 2:42 PM.
  const marine: Row = { headsign: 'Marine Drive & Wilson', buses: '15:11 15:31 17:19 17:33', none: true };
  const berwyn: Row = { headsign: 'Berwyn & Broadway', buses: '15:09 15:18 15:26 15:36 15:44 15:53 16:01 16:15' };
  it('CTA 146 to Marine Drive & Wilson at 2355, weekday PM peak: the line goes, and the 3:00 PM to Foster & Broadway is on the Shared stretch line', () => {
    const lines = card('146', 'pmPeak', [berwyn, marine], [{ sign: 'Foster & Broadway', buses: '15:00' }]);
    expect(lines['Marine Drive & Wilson']).toBeUndefined();
    expect(lines['Berwyn & Broadway']).toBe('8 trips from 3–5 PM');
    expect(lines['Shared stretch']).toBe('9 trips from 3–5 PM');
  });
  it('stays where it is the direction\'s only line, so the route never leaves the card', () => {
    expect(Object.keys(card('146', 'pmPeak', [marine], [{ sign: 'Foster & Broadway', buses: '15:00' }]))).toContain('Marine Drive & Wilson');
  });
  it('stays where the file has no count at all (built before this change)', () => {
    expect(card('146', 'pmPeak', [berwyn, { ...marine, none: undefined, uncounted: true }])['Marine Drive & Wilson']).toBeDefined();
  });
  it('stays where one of its buses leaves only from another of the card\'s stops', () => {
    expect(card('146', 'pmPeak', [berwyn, { ...marine, loneAt: { T: [930] } }], [], { stops: ['S', 'T'] })['Marine Drive & Wilson']).toBeDefined();
  });
});

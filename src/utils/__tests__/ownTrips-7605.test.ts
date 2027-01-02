import { describe, expect, it } from 'vitest';
import { keepsWaitByName } from '../../../shared/fewBusesKeptAsMain';
import { buildStopRoutes } from '../../../shared/stopRoutes';
import { stopCardLineText, stopRouteLines } from '../../../shared/stopCardLines';
import { KEPT_SHARED_LINES, keepsCardWords, keepsSharedLine, keepsSiteWords, keepsTripCount, offPaceTripWords } from '../../../shared/stopRowStages';
import { stopRouteLineHeadway } from '../../../shared/stopRowFigures';
import type { ShapeProperties } from '../../../shared/cardTypes';
import type { PeriodKey } from '../../../shared/config';

// CIV-7605 (Strategy, 2026-12-31): once a change of pace is left out, each destination's line counts only its own buses, and a bus whose destination
// has no line is on the Shared stretch line. Every time below is from the agency's timetable, week of December 28, 2026.
const times = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
type Row = { headsign: string; buses: string; lone?: string; every?: number; loneAt?: Record<string, number[]> };
const routeAt = (route: string, period: PeriodKey, rows: Row[], extra: Array<{ sign: string; buses: string }> = [], more: { stops?: string[]; pace?: boolean; slug?: string; dir?: number; named?: number; longest?: number; day?: 'Weekday' | 'Saturday' | 'Sunday' } = {}) => {
  const { stops = ['S'], slug = 'x', dir = 0, pace: leftOut = true, named, longest, day = 'Weekday' } = more, pace = { from: 1, every: 1, before: 2 };
  const all = [...rows.map(r => ({ sign: r.headsign, buses: r.buses })), ...extra], every = all.flatMap(r => times(r.buses)).sort((a, b) => a - b);
  const shared = { at: [every[0], every[every.length - 1], every.length], signs: all.map(r => r.sign).sort() };
  const features = rows.map(({ headsign, buses, lone, every: wait = 30, loneAt }, i) => {
    const own = times(buses), trips = [own[0], own[own.length - 1], own.length];
    return {
      type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
      properties: {
        routeId: route, shortName: route, directionId: dir, day, headsign, stretchRole: 'tail', stretchIndex: i, stretchCovers: ['main', i], headwayByPeriod: { [period]: wait }, headway: wait,
        ...(named ? {} : { rowPeriodEdge: { [period]: pace } }), stopHeadways: Object.fromEntries(stops.map(s => [s, wait])), stopPeriodHeadways: named ? {} : { [stops[0]]: { [period]: wait } }, departuresByHour: Object.fromEntries(own.map(t => [Math.floor(t / 60), 1])),
        stopOwnDepartures: { [stops[0]]: { [period]: named ?? own.length } }, stopOwnPeriodHeadways: named ? {} : { [stops[0]]: { [period]: wait } }, stopLoneDepartures: loneAt ?? (lone ? { [stops[0]]: times(lone) } : undefined),
        stopPeriodEdges: { [stops[0]]: {
          ...(leftOut ? { offPace: { [period]: [{ ...pace, late: true }] }, offPaceWaits: { [period]: [200, 200] } } : {}), sharedTrips: { [period]: shared }, ...(longest ? { sharedOffPace: { [period]: longest } } : {}),
          offPaceTrips: { [period]: trips }, ...(named ? { [period]: [every[0], every[every.length - 1], named] } : {}),
        } },
      } as unknown as ShapeProperties,
    };
  });
  const [r] = buildStopRoutes({
    siblingIdsByAgency: { [slug]: new Set(stops) }, routesByAgency: { [slug]: new Set([route]) }, layers: { [slug]: { type: 'FeatureCollection', features } as unknown as GeoJSON.FeatureCollection }, day, period,
  });
  return r;
};
const card = (...args: Parameters<typeof routeAt>) => {
  const r = routeAt(...args), period = args[1];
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
  it('reads one a feed writes as 0:46 with the late buses, after midnight', () => {
    const late = { S: { late: [times('23:10')[0], times('24:20')[0], 3] } }, clean = (w?: string) => w?.replace(/[\u00a0\u2060]/g, m => (m === '\u00a0' ? ' ' : ''));
    expect(clean(offPaceTripWords({ stopPeriodEdges: late, departuresByHour: { 23: 2, 24: 2 } } as unknown as ShapeProperties, 'S', 'late', new Map([['T', times('0:46')]]), id => id))).toMatch(/^4 trips from 11 PM–1 AM$/);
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
  it('VIA 28 at 12379, Saturday evening: a line whose trips fall from 3 to its own 1 leaves the other 2 on the Shared stretch line (the 7:15 is made up)', () => {
    const south = { headsign: 'Downtown via Southcross', buses: '19:15' }, only = { sign: 'Downtown Only via Southcross', buses: '20:12 21:49' };
    expect(card('28', 'evening', [south], [only], { named: 3 })).toEqual({ 'Shared stretch': '3 trips from 7–10 PM', 'Downtown via Southcross': '1 trip from 7–8 PM' });
    expect(card('28', 'evening', [south], [only], { named: 1 })['Shared stretch']).toBeUndefined();
  });
  it('adds no line where every bus has one', () => {
    expect(card('167', 'evening', rows)['Shared stretch']).toBeUndefined();
  });
  it('adds none where no words were left out', () => {
    expect(card('167', 'evening', rows, [queenAnne], { pace: false })['Shared stretch'] ?? '').not.toMatch(/trips/);
  });
});

describe('a line that keeps the site\'s words, by name (KEPT_PACE_LINES)', () => {
  const line = { directionId: 1, day: 'Weekday', headsign: 'Marine Drive & Wilson' } as const;
  it('is CTA 146 to Marine Drive & Wilson at four stops, weekday PM peak', () => {
    for (const stop of ['2354', '2355', '2357', '4593']) expect(keepsSiteWords('cta', '146', line, stop, 'pmPeak')).toBe(true);
  });
  it('is MVTA 465 and Roaring Fork SM from 6 to 9 AM, at stops where their first bus comes later', () => {
    const umn = { directionId: 0, day: 'Weekday', headsign: 'UMN' } as const;
    for (const stop of ['17780', '17863', '17865', '44062', '53307', '53308', '53309']) expect(keepsSiteWords('mvta', '465', umn, stop, 'amPeak')).toBe(true);
    for (const day of ['Weekday', 'Saturday', 'Sunday'] as const) expect(keepsSiteWords('rfta', 'SM', { directionId: 0, day, headsign: 'Snowmass' }, '660', 'amPeak')).toBe(true);
    expect([keepsSiteWords('mvta', '465', umn, '17780', 'midday'), keepsSiteWords('rfta', 'SM', { directionId: 0, day: 'Weekday', headsign: 'Snowmass' }, '272', 'amPeak')]).toEqual([false, false]);
  });
  it('is no other stop, part of the day, day, direction, destination, route or agency', () => {
    expect([
      keepsSiteWords('cta', '146', line, '2353', 'pmPeak'), keepsSiteWords('cta', '146', line, '2355', 'midday'), keepsSiteWords('cta', '146', { ...line, day: 'Saturday' }, '2355', 'pmPeak'),
      keepsSiteWords('cta', '146', { ...line, directionId: 0 }, '2355', 'pmPeak'), keepsSiteWords('cta', '146', { ...line, headsign: 'Berwyn & Broadway' }, '2355', 'pmPeak'),
      keepsSiteWords('cta', '147', line, '2355', 'pmPeak'), keepsSiteWords('ttc', '146', line, '2355', 'pmPeak'),
    ]).toEqual(Array(7).fill(false));
  });
  it('is every line of NYC M2 and Metro St. Louis 12 at the named stops, so the card gains no Shared stretch wait', () => {
    for (const headsign of ['LIMITED WASHINGTON HTS BROADWAY-168 ST', 'WASHINGTON HTS BWAY-168 ST via MADISON']) {
      for (const [stop, kept] of [['400224', true], ['404963', true], ['400042', false]] as const) expect(keepsSiteWords('nyct-bus-manhattan', 'M2', { directionId: 0, day: 'Weekday', headsign }, stop, 'amPeak')).toBe(kept);
    }
    for (const headsign of ['SCHANTZ & HWY 50 via ST CLAIR SQUARE', 'SHILOH SCOTT TC via ST. CLAIR SQUARE', 'SHILOH SCOTT TC']) {
      expect(keepsSiteWords('metrostlouis', '12', { directionId: 0, day: 'Weekday', headsign }, '15808', 'amPeak')).toBe(true);
    }
  });
  it('is TransLink 405 via Vulcan Way at seven stops, where its own number would be "every 30" over a wait of 37 (until CIV-8242)', () => {
    const vulcan = { directionId: 1, day: 'Weekday', headsign: 'Five Road via Vulcan Way' } as const;
    for (const stop of ['10112', '11564', '6772', '6773', '6774', '6775', '6776']) expect(keepsSiteWords('translink', '405', vulcan, stop, 'amPeak')).toBe(true);
    expect([keepsSiteWords('translink', '405', vulcan, '6771', 'amPeak'), keepsSiteWords('translink', '405', { ...vulcan, headsign: 'Five Road' }, '10112', 'amPeak')]).toEqual([false, false]);
  });
  it('drops the change of pace everywhere else, and keeps it there', () => {
    const lines = (stop: string) => card('146', 'pmPeak', [{ headsign: 'Marine Drive & Wilson', buses: '15:11 16:31 17:19 18:33' }], [], { slug: 'cta', dir: 1, stops: [stop] })['Marine Drive & Wilson'];
    expect(lines('S')).toMatch(/^4 trips from/);
    expect(lines('2355')).not.toMatch(/trips/);
  });
});

describe('a Shared stretch line that keeps its words, by name (KEPT_SHARED_LINES)', () => {
  const sunday = { directionId: 1, day: 'Sunday' } as const, near = (...stops: string[]) => new Set([...stops, 'T']);
  it('is Metro Transit 68 near 41294, 9980 and 9994, Sunday 6 to 9 AM', () => {
    for (const stop of ['41294', '9980', '9994']) expect(keepsSharedLine('metro-transit', '68', sunday, near(stop), 'amPeak')).toBe(true);
  });
  it('is no card of one stop, and no other stop, part of the day, day, direction, route or agency', () => {
    expect([
      keepsSharedLine('metro-transit', '68', sunday, new Set(['41294']), 'amPeak'), keepsSharedLine('metro-transit', '68', sunday, near('18095'), 'amPeak'),
      keepsSharedLine('metro-transit', '68', sunday, near('41294'), 'midday'), keepsSharedLine('metro-transit', '68', { ...sunday, day: 'Weekday' }, near('41294'), 'amPeak'),
      keepsSharedLine('metro-transit', '68', { ...sunday, directionId: 0 }, near('41294'), 'amPeak'), keepsSharedLine('metro-transit', '62', sunday, near('41294'), 'amPeak'),
      keepsSharedLine('ttc', '68', sunday, near('41294'), 'amPeak'),
    ]).toEqual(Array(7).fill(false));
    for (const name of Object.keys(KEPT_SHARED_LINES)) expect(name.split('::')[2].split('|')).toHaveLength(3);
  });
  it.each([['metro-transit', '68', 'Sunday', 'amPeak', '41294'], ['njt', '167', 'Weekday', 'midday', '394'], ['njt', '197', 'Weekday', 'pmPeak', '27508']] as const)(
    '%s %s keeps the number that the longest wait takes off elsewhere', (slug, route, day, period, stop) => {
      const rows = [{ headsign: 'A', buses: '7:28 8:19' }, { headsign: 'B', buses: '6:56 8:08 8:57' }];
      const at = (stops: string[]) => routeAt(route, period, rows, [], { slug, dir: 1, day, stops, longest: 200 }).branches;
      const kept = at([stop, 'T']), other = at(['elsewhere', 'T']), alone = at([stop]);
      expect([kept, other, alone].map(b => [b.every(x => x.sharedKept === true), b.every(x => x.sharedOffPace === 200)])).toEqual([[true, false], [false, true], [false, true]]);
      const pair = (own: typeof kept) => own.map((b, i) => ({ ...b, periodText: undefined, paceLeftOut: undefined, rowHeadway: i ? 40 : 60 }));
      expect(stopRouteLineHeadway(pair(kept), period)).toBe(30);
      expect(stopRouteLineHeadway(pair(other), period)).toBeNull();
    });
});

describe('NJ Transit 165 to Parkway Express Westwood near 39072, weekday PM peak', () => {
  const line = { directionId: 1, day: 'Weekday', headsign: 'PARKWAY EXPRESS WESTWOOD' } as const;
  it('keeps its words on a card with that stop, though they are read at another of its stops', () => {
    expect(keepsCardWords('njt', '165', line, '1257', new Set(['1257', '39072']), 'pmPeak')).toBe(true);
    expect(keepsCardWords('njt', '165', line, '1257', new Set(['1257', '1258']), 'pmPeak')).toBe(false);
  });
  it('TransLink 601 to Bridgeport keeps its words on the card with 7435 and 7512, and not on the card of stops beside it', () => {
    const bridgeport = { directionId: 0, day: 'Weekday', headsign: 'Bridgeport Station' } as const, at = (...stops: string[]) => keepsCardWords('translink', '601', bridgeport, stops[0], new Set(stops), 'amPeak');
    expect([at('7436', '7510', '7435', '7511', '7512'), at('7436', '7510', '7437', '7511')]).toEqual([true, false]);
  });
  it('Champaign 12 to Illinois Terminal keeps its words on a card with GRNGWN:8, and not on the card of the Illini Union stops alone', () => {
    const terminal = { directionId: 1, day: 'Weekday', headsign: 'Illinois Terminal' } as const, at = (...stops: string[]) => keepsCardWords('mtd-champaign', '12', terminal, stops[0], new Set(stops), 'amPeak');
    expect([at('IU:1', 'IU:2', 'GRNGWN:8'), at('IU', 'IU:1', 'IU:2', 'IU:9')]).toEqual([true, false]);
  });
  it.each([['rtl', '8', 0, 'Weekday', 'amPeak', 'Promenades St-Bruno', '3704'], ['metro-transit', '68', 0, 'Sunday', 'pmPeak', 'Downtown St Paul / Via Southview', '9994'], ['metrobus', '10', 0, 'Weekday', 'amPeak', 'AVALON MALL - MUN CENTRE - DOWNTOWN', '1385']] as const)(
    '%s %s keeps its words on a card with its named stop, and on no other card', (slug, route, directionId, day, period, headsign, stop) => {
      expect([['S', stop], ['S', 'T']].map(stops => keepsCardWords(slug, route, { directionId, day, headsign }, stops[0], new Set(stops), period))).toEqual([true, false]);
    });
  it('NJ Transit 167 near 394, weekday midday, keeps every line\'s words, and only on a card of several stops', () => {
    const dumont = { directionId: 1, day: 'Weekday', headsign: '95 EXPRESS TEANECK RD DUMONT' } as const, at = (...stops: string[]) => keepsCardWords('njt', '167', dumont, stops[0], new Set(stops), 'midday');
    expect([at('392', '394'), at('394'), at('392', '410')]).toEqual([true, false, false]);
  });
  it.each([['cttransit', '212', 0, 'amPeak', '4379'], ['njt', '113', 1, 'pmPeak', '16653'], ['translink', '152', 0, 'pmPeak', '3469']] as const)(
    '%s %s keeps the whole card near its named stop', (slug, route, directionId, period, stop) => {
      const any = { directionId, day: 'Weekday', headsign: 'Anywhere' } as const;
      expect([[stop, 'T'], ['S', 'T'], [stop]].map(stops => keepsCardWords(slug, route, any, stops[0], new Set(stops), period))).toEqual([true, false, false]);
    });
  it('does so for no other name in the list', () => {
    expect(keepsCardWords('cta', '146', { directionId: 1, day: 'Weekday', headsign: 'Marine Drive & Wilson' }, '2353', new Set(['2353', '2355']), 'pmPeak')).toBe(false);
  });
});

describe('a line that keeps its trip count by name (KEPT_TRIP_COUNTS)', () => {
  const line = { directionId: 0, day: 'Weekday', headsign: 'NEWARK SOUTH STREET' } as const;
  it('is NJ Transit 34 to South Street at 19441 and 40941, weekday PM peak, and nowhere else', () => {
    expect([['34', '40941', 'pmPeak'], ['34', '19441', 'pmPeak'], ['34', '43165', 'pmPeak'], ['34', '40941', 'midday'], ['39', '40941', 'pmPeak']].map(([route, stop, period]) => keepsTripCount('njt', route, line, stop, period as PeriodKey))).toEqual([true, true, false, false, false]);
  });
  it('and M5 to 31 St keeps its wait though two of its three buses are counted at 400617, weekday 6-9 AM', () => {
    const m5 = { directionId: 1, day: 'Weekday', headsign: '31 ST 6 AV' } as const;
    expect([['400617', '400618'], ['400618']].map(stops => keepsWaitByName('nyct-bus-manhattan', 'M5', m5, stops, 'amPeak'))).toEqual([true, false]);
    expect(keepsWaitByName('nyct-bus-manhattan', 'M5', { ...m5, headsign: 'LIMITED 31 ST 6 AV' }, ['400617'], 'amPeak')).toBe(false);
  });
  it('and YRT Blue on a card with 9789, though its words are read at another of the card\'s stops', () => {
    const finch = { directionId: 1, day: 'Weekday', headsign: 'Finch GO Bus Terminal' } as const;
    expect([['9791', '9789'], ['9791', '2772']].map(stops => keepsTripCount('yrt', 'blue', finch, '9791', 'evening', new Set(stops)))).toEqual([true, false]);
    expect(keepsTripCount('njt', '34', line, '43165', 'pmPeak', new Set(['43165', '19441']))).toBe(false);
  });
  it('and YRT Blue to Finch GO at 9789, weekday evening', () => {
    const finch = { directionId: 1, day: 'Weekday', headsign: 'Finch GO Bus Terminal' } as const;
    expect([['9789', 'evening'], ['9791', 'evening'], ['9789', 'pmPeak']].map(([stop, period]) => keepsTripCount('yrt', 'blue', finch, stop, period as PeriodKey))).toEqual([true, false, false]);
  });
});

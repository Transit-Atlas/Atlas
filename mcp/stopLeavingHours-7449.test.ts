/**
 * CIV-7449: a stop card line with no figure gives the trips leaving that stop, and stop_frequency says the same as the app's card.
 * Washington State Ferries route 37, weekday overnight: Bainbridge Island's boats leave at 4:45 and 5:20 AM, Seattle's at 5:30, and
 * both ends read the whole line's trips.
 */
import { describe, expect, it } from 'vitest';
import { periodWithHours } from '../shared/config';
import { leavingHoursText, type LeavingHoursByStop } from '../shared/leavingHours';
import { memoryStore } from '../shared/mcpMemoryStore';
import { stopRoutePeriodBit } from '../shared/stopRoutePeriods';
import { buildStopRoutes, stopRoutePeriodBits } from '../shared/stopRoutes';
import { stopOwnTrips } from './stopOwnTrips';

const SAVED: LeavingHoursByStop = { 37: { 3: [leavingHoursText([285, 320]), '', ''], 7: [leavingHoursText([330]), '', ''], 9: ['', '', ''] } };
const NIGHT = periodWithHours('overnight');
const line = (directionId: number, headsign: string, stopOrder: string[]) => ({
  type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] },
  properties: { routeId: '37', routeShortName: '', routeLongName: 'Seattle - Bainbridge Island', agencyName: 'Washington State Ferries', agencySlug: 'fixture', routeType: 4, day: 'Weekday', directionId, headsign, stopOrder, stopHeadways: {}, headway: null, tier: 'span', headwayByPeriod: { overnight: 20 }, routeFilterHeadwayByPeriod: { overnight: null }, routeRunsByPeriod: { overnight: false }, departuresByHour: { 2: 1, 4: 1, 5: 2 } },
});
const stop = (stopId: string, stopName: string, lat: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [-122.3, lat] }, properties: { stopId, stopName, routeIds: ['37'], routePeriodBits: [stopRoutePeriodBit('Weekday', 'overnight')] } });
const STOPS = [stop('3', 'Bainbridge Island', 47.62), stop('7', 'Seattle', 47.6), stop('9', 'Arrivals only', 47.5)];
const LINES = [line(0, 'Bainbridge Island', ['7', '3']), line(1, 'Seattle', ['3', '7'])];
const AGENCY = { slug: 'fixture', name: 'Fixture Ferries', region: 'Washington', cities: ['Seattle'], lastFeedExpiry: '20271231', center: [47.6, -122.3] as [number, number] };
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

async function mcpWords(stopId: string, leaving?: LeavingHoursByStop | 'fails') {
  const data = await import('./atlasData');
  const store = memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: copy([...LINES, ...STOPS]) } } as never);
  data.useStore({ ...store, stopEdges: async () => { if (leaving === 'fails') throw new Error('no answer'); return { version: 1 as const, edges: {}, ...(leaving ? { leaving } : {}) }; } });
  const res = await data.stopFrequency((await data.findAgency('FX'))!, '', 'Weekday', null, stopId) as { routes: Array<{ allDestinations?: Record<string, string> }>; noNumber: Array<{ own?: number }>; servedWithoutDepartures?: string[] };
  return { text: res.routes.map(r => r.allDestinations?.[NIGHT]), own: res.noNumber.map(n => n.own), without: res.servedWithoutDepartures?.length ?? 0 };
}
const cardWords = (stopId: string, leaving?: LeavingHoursByStop) => buildStopRoutes({
  siblingIdsByAgency: { fixture: new Set([stopId]) }, routesByAgency: { fixture: new Set(['37']) },
  routePeriodBitsByAgency: { fixture: stopRoutePeriodBits(STOPS.filter(s => s.properties.stopId === stopId).map(s => s.properties)) },
  leavingByAgency: { fixture: { hours: leaving, stationOf: () => null } },
  layers: { fixture: { type: 'FeatureCollection', features: copy(LINES) } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'overnight',
}).map(r => r.noNumber?.text);

describe('stop_frequency and the app\'s stop card say the same for a line with no figure (CIV-7449)', () => {
  it.each([['3', /^2 trips from 4/, 2], ['7', /^1 trip from 5/, 1]] as const)('stop %s', async (stopId, said, buses) => {
    const mcp = await mcpWords(stopId, SAVED);
    expect(mcp.text).toEqual(cardWords(stopId, SAVED));
    expect(mcp.text[0]).toMatch(said);
    expect(mcp.own).toEqual([buses]);
  });
  it('neither has a line where none leave, and stop_frequency names the route as having none', async () => {
    expect(cardWords('9', SAVED)).toEqual([]);
    expect(await mcpWords('9', SAVED)).toEqual({ text: [], own: [], without: 1 });
  });
  it('legitimate: both keep today\'s words on files without the hours', async () => {
    const mcp = await mcpWords('3');
    expect(mcp.text).toEqual(cardWords('3'));
    expect(mcp.text).toHaveLength(1);
    expect(mcp.own).toEqual([undefined]);
  });
  it('legitimate: and where the file can\'t be read', async () => {
    expect(await mcpWords('3', 'fails')).toEqual(await mcpWords('3'));
  });
  it('the timetable check after it leaves those words alone', () => {
    const card = { routes: [{ route: '37', destinations: [], allDestinations: { [NIGHT]: 'the card\'s words' } }] };
    expect(stopOwnTrips(card, [{ route: '37', period: 'overnight', own: 2 }], null, new Map([['37', '37']]), true)).toMatchObject(card);
  });
});

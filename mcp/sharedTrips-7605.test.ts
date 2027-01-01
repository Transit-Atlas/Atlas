/**
 * CIV-7605: where the site's Shared stretch line says only trips ("11 trips from 4–7 PM"), Atlas Studio says them too. Without them a bus
 * to a destination with no line of its own was in no part of Studio's answer. Times: Staten Island S96 at 200310, week of December 28, 2026.
 */
import { expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { periodWithHours } from '../shared/config';
import { memoryStore } from '../shared/mcpMemoryStore';
import { buildStopRoutes } from '../shared/stopRoutes';
import { stopCardLineText, stopRouteLines } from '../shared/stopCardLines';

const times = (s: string) => s.split(' ').map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
const plain = (s: string) => s.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

/** What the site's Shared stretch line and Studio's W Shore Plaza row say, where the direction's buses at the stop go to `signs`. */
async function answers(signs: string[]) {
  const own = times('16:16 16:46 16:47 17:26 17:27 17:46 18:01 18:15 18:31 18:45'), pace = { from: 1, every: 1, before: 2 };
  const properties = {
    routeId: 'S96', shortName: 'S96', directionId: 0, day: 'Weekday', headsign: 'W Shore Plaza', stretchRole: 'tail', stretchIndex: 0, stretchCovers: ['main', 0], headwayByPeriod: { pmPeak: 30 }, headway: 30,
    rowPeriodEdge: { pmPeak: pace }, stopHeadways: { S: 30 }, stopPeriodHeadways: { S: { pmPeak: 30 } }, departuresByHour: { 16: 3, 17: 3, 18: 4 },
    stopOwnDepartures: { S: { pmPeak: own.length } }, stopOwnPeriodHeadways: { S: { pmPeak: 30 } }, stopLoneDepartures: { S: times('17:07') },
    stopPeriodEdges: { S: { offPace: { pmPeak: [{ ...pace, late: true }] }, offPaceWaits: { pmPeak: [200, 200] }, sharedTrips: { pmPeak: { at: [own[0], own[9], 11], signs } }, offPaceTrips: { pmPeak: [own[0], own[9], own.length] } } },
  } as unknown as ShapeProperties;
  const line = () => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: structuredClone(properties) });
  const [r] = buildStopRoutes({ siblingIdsByAgency: { x: new Set(['S']) }, routesByAgency: { x: new Set(['S96']) }, layers: { x: { type: 'FeatureCollection', features: [line()] } as unknown as GeoJSON.FeatureCollection }, day: 'Weekday', period: 'pmPeak' });
  const shared = stopRouteLines({ branches: r.branches, shortName: r.shortName, longName: r.longName, period: 'pmPeak' }).find(l => l.kind === 'shared');

  const data = await import('./atlasData');
  const agency = { slug: 'x', name: 'x', region: '', cities: [], lastFeedExpiry: '20271231', center: [0, 0] as [number, number] };
  const stop = { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { stopId: 'S', stopName: 'Here', routeIds: ['S96'] } };
  data.useStore(memoryStore({ catalog: [agency], files: { x: [line(), stop] } } as never));
  const res = await data.stopFrequency(agency as never, '', 'Weekday', null, 'S') as { routes: { destinations: { periods: Record<string, string> }[] }[] };
  return { site: shared && plain(stopCardLineText(shared)), studio: res.routes.flatMap(x => x.destinations).map(d => plain(d.periods[periodWithHours('pmPeak')] ?? '')) };
}

it('a bus to Teleport has no line, so both count it with every bus', async () => {
  const { site, studio } = await answers(['Teleport', 'W Shore Plaza']);
  expect(site).toBe('11 trips from 4–7 PM');
  expect(studio).toEqual([expect.stringMatching(/^10 trips from 4.*; with every branch that shares this stretch counted together, 11 trips from 4/)]);
});

it('where every bus has a line, neither adds one', async () => {
  const { site, studio } = await answers(['W Shore Plaza']);
  expect(site).toBeUndefined();
  expect(studio).toEqual([expect.stringMatching(/^10 trips from 4[^;]*$/)]);
});

/**
 * CIV-7593: a station's few buses are saved at the platforms they leave from. Atlas Studio reads only route rows, with no stop points to
 * say which stops are one station, and the site's card of a station alone doesn't list its platforms, so both kept a wait there for 2 buses.
 * Each test asks Studio and opens the site's card on the same real rows (dry run 52655306137, only these stations).
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { ShapeProperties } from '../shared/cardTypes';
import { memoryStore } from '../shared/mcpMemoryStore';
import { openStop, stopCardLines, stopCardReader } from '../shared/stopCard';
import { stopCardLineText } from '../shared/stopCardLines';
import type { AgencyStopEdges } from '../shared/stopEdges';
import { mostBusesHere, savedBusesHere, stopsCountedOnce, withPlatforms } from '../shared/stopFewBuses';

const REAL = JSON.parse(readFileSync(new URL('./__fixtures__/stations-civ7593.json', import.meta.url), 'utf8')) as Record<string, { features: GeoJSON.Feature[]; file: AgencyStopEdges }>;
const plain = (s: string | undefined) => s?.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

/** The late line to `to` at the stop, on the site's card and in Studio's answer. */
async function bothAnswers(slug: string, day: 'Weekday' | 'Sunday', stopId: string, to: string) {
  const { features, file } = REAL[slug];
  const layers = { [slug]: { type: 'FeatureCollection', features: structuredClone(features) } } as never;
  const stop = openStop(layers, `${slug}::${stopId}`)!;
  const site = stopCardLines(stop, stopCardReader(layers, stop, { [slug]: file })(day, 'late'), 'late').flatMap(r => r.lines).filter(l => l.branch?.headsign === to && l.kind !== 'shared').map(l => plain(stopCardLineText(l)));

  const data = await import('./atlasData');
  const agency = { slug, name: slug, region: '', cities: [], lastFeedExpiry: '20271231', center: [0, 0] as [number, number] };
  data.useStore({ ...memoryStore({ catalog: [agency], files: { [slug]: structuredClone(features) } } as never), stopEdges: async () => file });
  const res = await data.stopFrequency(agency as never, '', day, null, stopId) as { routes: { destinations: { towards: string; periods: Record<string, string> }[] }[] };
  const studio = res.routes.flatMap(r => r.destinations).filter(d => d.towards === to).flatMap(d => Object.entries(d.periods).filter(([label]) => label.startsWith('Late')).map(([, text]) => plain(text)?.split(';')[0]));
  return { site, studio };
}

it.each(['31036', '14785'])('SEPTA 113 to Ridge-Market at Chester Transit Center (%s), weekday late: 2 trips on the site and in Studio', async stopId => {
  expect(await bothAnswers('septa', 'Weekday', stopId, 'Ridge-Market')).toEqual({ site: ['2 trips from 12–2 AM'], studio: ['2 trips from 12–2 AM'] });
});

it.each(['STN_C05', 'PF_C05_1'])('WMATA Silver to Largo at Rosslyn (%s), Sunday late: 2 trips on the site and in Studio', async stopId => {
  expect(await bothAnswers('wmata', 'Sunday', stopId, 'Largo')).toEqual({ site: ['2 trips from 11 PM–12 AM'], studio: ['2 trips from 11 PM–12 AM'] });
});

it('a line at the same station with enough trains keeps its wait', async () => {
  expect(await bothAnswers('wmata', 'Sunday', 'STN_C05', 'Ashburn')).toEqual({ site: ['every 15 min'], studio: ['Every 15 min from 11 PM to 2 AM'] });
});

it('a bus saved at two platforms of a station is one bus', () => {
  const stations = new Map([['1', 'S'], ['2', 'S'], ['9', 'OTHER']]), card = withPlatforms(new Set(['S']), stations), groups = stopsCountedOnce(card, stations);
  const both = [{ trip: 'a', minute: 1390 }, { trip: 'b', minute: 1420 }];
  const row = { stopFewBuses: { 1: { late: both }, 2: { late: both.map(b => ({ ...b, minute: b.minute + 1 })) } }, stopOwnDepartures: { S: { late: 2 }, 1: { late: 2 }, 2: { late: 2 } } } as unknown as ShapeProperties;
  expect(groups).toEqual([['S', '1', '2']]);
  expect(savedBusesHere([row], card, 'late')).toEqual([1390, 1420, 2]);
  expect(mostBusesHere([row], groups, 'late')).toBe(2);
});

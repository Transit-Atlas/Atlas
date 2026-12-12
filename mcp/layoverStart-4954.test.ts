/**
 * CIV-4954 (#1371): LA Metro 40 toward Redondo Beach leaves its yard stop "Division 13 Layover", then Patsaouras Transit Plaza.
 * Under LA Metro's lastOpenStopNames setting (CIV-4022, Ryan 2026-12-06: no yard or closed-stop starting names), route_frequency's
 * branches start at Patsaouras, not the yard. An agency without the setting keeps its first stop.
 */
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { firstRiderStop, lastRiderStop } from '../shared/layoverStop';

const AGENCY = { slug: 'lam', name: 'Layover Metro', region: 'California', cities: ['Los Angeles'], lastFeedExpiry: '20271231', center: [34.05, -118.25] as [number, number] };
const row = {
  routeId: '40', routeShortName: '40', routeLongName: 'Metro Local Line', directionId: 1, day: 'Weekday', headsign: 'Redondo Beach Transit Center',
  departuresInDay: 90, departuresByHour: { 7: 6, 8: 6 }, stopOrder: ['3708', '30000', '683', '9999'],
};
const stop = (stopId: string, stopName: string, lon: number) => ({ geometry: { type: 'Point', coordinates: [lon, 34] }, properties: { stopId, stopName, routeIds: ['40'] } });
const features = [
  { geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] }, properties: row },
  stop('3708', 'Division 13 Layover', -118.23), stop('30000', 'Patsaouras Transit Plaza', -118.234), stop('683', 'Cesar E Chavez / Vignes', -118.236), stop('9999', 'Redondo Beach Transit Center', -118.39),
];

async function branches(lastOpenStopNames: boolean) {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { lam: { shortName: 'LAM', parentAgency: null, ...(lastOpenStopNames ? { lastOpenStopNames: true } : {}) } }, files: { lam: JSON.parse(JSON.stringify(features)) } }));
  const a = (await data.findAgency('Layover Metro'))!;
  const rows = await data.routeList(a, 'Weekday');
  const r = await data.routeWithRows(a, 'Weekday', data.findRoute(rows, '40')!);
  return { branches: await data.branchesOf(a, 'Weekday', r), stops: await data.stopsInOrderOf(a, 'Weekday', r) };
}

describe('a branch never starts at a layover stop under lastOpenStopNames (CIV-4954)', () => {
  it('names the first stop riders can use', async () => {
    const { branches: b, stops } = await branches(true);
    expect(b[0]).toMatchObject({ from: 'Patsaouras Transit Plaza', to: 'Redondo Beach Transit Center' });
    expect(stops[0]).toMatchObject({ from: 'Patsaouras Transit Plaza', to: 'Redondo Beach Transit Center' });
  });
  it('keeps the feed\'s first stop for an agency without the setting', async () => {
    const { branches: b } = await branches(false);
    expect(b[0]).toMatchObject({ from: 'Division 13 Layover' });
  });
  it('a list of only layovers keeps its ends', () => {
    const names = ['A Layover', 'B Layover'];
    expect(firstRiderStop(names, n => n, true)).toBe('A Layover');
    expect(lastRiderStop(names, n => n, true)).toBe('B Layover');
    expect(lastRiderStop(['X', 'Y Layover'], n => n, true)).toBe('X');
  });
});

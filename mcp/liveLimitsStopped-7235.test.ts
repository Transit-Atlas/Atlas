/**
 * CIV-7235 (Atlas-Internal#2278): MiWay's "Live records only routes…" left out the 126 and 135, which Live records, while they were
 * out for the holidays: the names came from the current schedule alone.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import type { LiveReader } from './liveData';

const coverage = { slug: 'miway', feeds: ['vehicle positions'], routes: ['101', '126'], firstDay: '2026-12-12', lastDay: '2026-12-27', daysRecorded: 16, recordingNow: true, archiveOnly: false };
const reader = { manifest: async () => ({ agency: 'miway', thisWeek: null, lastWeek: null, routes: ['101'] }), ranking: async () => ({ held: [], routes: [] }), route: async () => null, coverage: async () => coverage } as unknown as LiveReader;
vi.mock('./liveData', () => ({ liveReader: () => reader }));
const data = await import('./atlasData');
const { liveHandlers } = await import('./liveTools');

const line = (id: string) => ({ geometry: { type: 'LineString' }, properties: { routeId: id, routeShortName: id, routeLongName: `${id} Express`, routeType: 3, day: 'Weekday', directionId: 0, headway: 30, headsign: 'City Centre', headwayByPeriod: { midday: 30 }, stopOrder: ['a', 'b'] } });
const out = (routeId: string) => ({ routeId, shortName: routeId, longName: `${routeId} Express`, routeType: 3, backOn: '2027-01-04' });
const limits = async () => JSON.stringify(await liveHandlers.route_reliability({ agency: 'MiWay' }));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-28T17:00:00Z') });
  data.useStore(memoryStore({
    catalog: [{ slug: 'miway', name: 'MiWay', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { miway: { shortName: '', parentAgency: null, timezone: 'America/Toronto' } },
    files: { miway: [line('1'), line('101')] }, index: [], stopped: { miway: [out('126'), out('302')] },
  }));
});
afterEach(() => { vi.useRealTimers(); });

it('names a recorded route that is out for a break, and no route Live does not record', async () => {
  expect(await limits()).toContain('Live records only routes 101, 126.');
});

it('names what the schedule has once the route is due back', async () => {
  vi.setSystemTime(new Date('2027-01-04T17:00:00Z'));
  expect(await limits()).toContain('Live records only route 101.');
});

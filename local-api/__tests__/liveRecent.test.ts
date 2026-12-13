import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const routeFile = new Map<string, { shortName: string; displayName: string }>();
vi.mock('../routeNames.js', () => ({ routeNames: async () => routeFile }));
import liveRecent from '../live-recent.js';
import { useNowSource } from '../../mcp/liveNowData.js';
import { getPolledRoute } from '../../shared/livePollingConfig.js';

const ask = async (route: string) => (await liveRecent.fetch(new Request(`http://x/api/live-recent?agency=ttc&route=${route}`))).json() as Promise<{ noData?: boolean; snapshots?: { v: unknown[][] }[] }>;

describe("the Live card's recorded half hour (CIV-2047)", () => {
  // The agency's route file (routeNames): empty unless a test names its routes, so no test reaches the network.
  beforeEach(() => { routeFile.clear(); });
  afterEach(() => { useNowSource(null); });
  it("reads route_now's recordings, keeping only the asked route's vehicles", async () => {
    const id = getPolledRoute('ttc', '501')!.routeIds[0];
    useNowSource({ snapshots: async () => [{ capturedAt: 100, vehicles: [{ id: 'a', r: id, tripId: 't1', d: 0, lat: 43.6, lon: -79.4, t: 99 }, { id: 'b', r: 'other', tripId: 't2', d: 0, lat: 43.6, lon: -79.4, t: 99 }] }] });
    const j = await ask('501');
    expect(j.snapshots?.[0].v).toEqual([['a', 't1', 43.6, -79.4, 99]]);
  });
  it('says there is nothing without the read token, so the card builds its history from its polls', async () => {
    useNowSource(null);
    expect((await ask('501')).noData).toBe(true);
  });
  it('answers an analysed route Live shows without polling it (CIV-3815: TTC 7 had no live range on its card)', async () => {
    // The agency's route file names route_id 7 as "7"; the recorder keeps every TTC route.
    routeFile.set('7', { shortName: '7', displayName: '' }).set('29', { shortName: '29', displayName: '' });
    useNowSource({ snapshots: async () => [{ capturedAt: 100, vehicles: [{ id: 'a', r: '7', tripId: 't1', d: 0, lat: 43.6, lon: -79.4, t: 99 }, { id: 'b', r: '29', tripId: 't2', d: 0, lat: 43.6, lon: -79.4, t: 99 }] }] });
    const j = await ask('7');
    expect(j.noData).toBeUndefined();
    expect(j.snapshots?.[0].v).toEqual([['a', 't1', 43.6, -79.4, 99]]);
  });
});

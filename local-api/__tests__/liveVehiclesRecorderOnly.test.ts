import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { fromRecorder } from '../live-vehicles.js';
import { snapshotFor } from '../../workers/gtfs-rt-archiver/src/v2.js';
import { liveRecorderFeed } from '../../shared/liveRecorderFeeds.js';
import { liveSlotKey, slotOf } from '../../shared/liveSlots.js';
import { livePaceSec } from '../../shared/rules/live.js';
import { useNowSource } from '../../mcp/liveNowData.js';
import { fixturePositions, fixtureTrips, FIXTURE_NOW } from '../../shared/__tests__/fixtures/liveFeeds.js';

vi.mock('../stopNames.js', () => ({ stopPlaces: async () => new Map() }));
vi.mock('../scheduleTrips.js', async (orig) => ({ ...(await orig<typeof import('../scheduleTrips.js')>()), scheduleTrips: async () => null }));
// The agency's route file: the fixture's two route ids under short names of their own.
vi.mock('../routeNames.js', () => ({
  routeNames: async () => new Map([['5677', { shortName: '1' }], ['99', { shortName: '99' }]]),
}));

afterEach(() => { vi.restoreAllMocks(); useNowSource(null); });

describe('CIV-4187: an agency only the recorder polls (Spokane) answers on the Mac with its vehicles', () => {
  it('names every route the recorder keeps from the route file, so no vehicle is skipped', async () => {
    const slug = 'spokane';
    const feed = liveRecorderFeed(slug)!;
    expect(feed.routeFilterSource).toBe('.+');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: unknown) =>
      new Response(new Uint8Array(/Vehicle/i.test(String(u)) ? fixturePositions() : fixtureTrips()).buffer, { status: 200 }));
    const slot = slotOf(FIXTURE_NOW, livePaceSec(slug));
    const snap = await snapshotFor(feed, { BUCKET: {} as R2Bucket }, slot);
    const stored = new Map([[liveSlotKey(slug, slot), new Uint8Array(gzipSync(JSON.stringify(snap)))]]);
    useNowSource({ snapshots: async () => [], store: async key => stored.get(key) ?? null });
    vi.spyOn(Date, 'now').mockReturnValue(FIXTURE_NOW * 1000);

    const body = await (await fromRecorder(slug))!.json();
    const routes = Object.fromEntries(body.vehicles.map((v: { id: string; routeShortName: string }) => [v.id, v.routeShortName]));
    expect(routes).toMatchObject({ v1: '1', v2: '1', v3: '99', v4: '1' });
  });
});

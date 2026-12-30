import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STUDIO_FILES_PREFIX } from '../../../shared/studioFiles';
import { studioVehiclesFileName } from '../../../shared/studioVehicles';
import recorder from './index';
import { clearRouteModes, JOIN_MODES_MINUTE, JOINED_WAIT_MS, joinModesRun, ROUTE_MODES_KEY, routeModeOf } from './routeModes';

// The recordings and packs themselves are v2.test.ts's.
vi.mock('./v2', () => ({ recordRun: async () => [], packRun: async () => [] }));
const HOUR = Date.UTC(2026, 11, 30, 12), AT = HOUR + JOIN_MODES_MINUTE * 60_000;
const own = (slug: string) => `${STUDIO_FILES_PREFIX}${studioVehiclesFileName(slug)}`;
const feeds = ['ttc', 'yrt', 'drt'].map(slug => ({ slug }));

/** Two pretend buckets with every read counted; a key in `broken` fails. */
function storage(files: Record<string, unknown>, broken: string[] = []) {
  const live = new Map<string, string>(), studio = new Map(Object.entries(files).map(([slug, f]) => [own(slug), JSON.stringify(f)]));
  const reads: string[] = [];
  const bucket = (held: Map<string, string>) => ({
    get: async (key: string) => { reads.push(key); if (broken.includes(key)) throw new Error('500'); const t = held.get(key); return t === undefined ? null : { text: async () => t }; },
    put: async (key: string, body: string) => { held.set(key, body); },
  }) as unknown as R2Bucket;
  const BUCKET = bucket(live), STUDIO_BUCKET = bucket(studio);
  /** Each run has an env of its own, as in index.ts. */
  return { live, studio, reads, env: () => ({ BUCKET, STUDIO_BUCKET }) };
}
const files = { ttc: { routeModes: { '501': 0, '29': 3 } }, yrt: { routeModes: { '1': 3 } }, drt: {} };
/** What a new isolate's first minute does: every agency asks at once. */
const firstMinute = async (s: ReturnType<typeof storage>, now: number) => {
  clearRouteModes();
  s.reads.length = 0;
  const env = s.env(), of = await Promise.all(feeds.map(f => routeModeOf(env, f.slug, now)));
  return [of[0]?.('501'), of[0]?.('29'), of[1]?.('1'), of[2]];
};

describe('every agency’s route modes in one file (CIV-7942)', () => {
  beforeEach(clearRouteModes);
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('a new isolate reads the one file, with the same answers as from each agency’s own', async () => {
    const s = storage(files), before = await firstMinute(s, AT);
    expect(before).toEqual([0, 3, 3, undefined]);
    expect(s.reads.sort()).toEqual([ROUTE_MODES_KEY, ...feeds.map(f => own(f.slug))].sort());
    expect((await joinModesRun(feeds, s.env(), AT)).map(r => r.status)).toEqual(['fulfilled']);
    expect(await firstMinute(s, AT + 60_000)).toEqual(before);
    expect(s.reads).toEqual([ROUTE_MODES_KEY]);
  });

  it('is joined in one minute of the hour only', async () => {
    const s = storage(files);
    let runs = 0;
    for (let m = 0; m < 60; m++) runs += (await joinModesRun(feeds, s.env(), HOUR + m * 60_000)).length;
    expect(runs).toBe(1);
    expect(s.reads).toHaveLength(feeds.length);
  });

  it('an agency whose file could not be read is left out, and its own file is read', async () => {
    const broken = [own('yrt')], s = storage(files, broken);
    await joinModesRun(feeds, s.env(), AT);
    broken.length = 0;
    expect(await firstMinute(s, AT + 60_000)).toEqual([0, 3, 3, undefined]);
    expect(s.reads).toEqual([ROUTE_MODES_KEY, own('yrt')]);
  });

  it('is not written when no file could be read, so the last one stays', async () => {
    const s = storage(files, feeds.map(f => own(f.slug)));
    s.live.set(ROUTE_MODES_KEY, 'the last one');
    expect((await joinModesRun(feeds, s.env(), AT)).map(r => r.status)).toEqual(['rejected']);
    expect(s.live.get(ROUTE_MODES_KEY)).toBe('the last one');
  });

  it('an old, broken or unreadable joined file is passed over', async () => {
    const s = storage(files);
    await joinModesRun(feeds, s.env(), AT);
    expect(await firstMinute(s, AT + 3 * 3_600_000)).toEqual([0, 3, 3, undefined]);
    expect(s.reads).toHaveLength(1 + feeds.length);
    s.live.set(ROUTE_MODES_KEY, '{"at":');
    expect(await firstMinute(s, AT)).toEqual([0, 3, 3, undefined]);
    expect(await firstMinute(storage(files, [ROUTE_MODES_KEY]), AT)).toEqual([0, 3, 3, undefined]);
  });

  it('a joined file that never answers costs three seconds, not the snapshot, and is asked for once', async () => {
    vi.useFakeTimers();
    const s = storage(files), env = s.env(), get = env.BUCKET.get.bind(env.BUCKET);
    let asked = 0;
    env.BUCKET.get = ((key: string) => (key === ROUTE_MODES_KEY ? (asked++, new Promise(() => {})) : get(key))) as typeof env.BUCKET.get;
    const all = Promise.all(feeds.map(f => routeModeOf(env, f.slug, AT)));
    await vi.advanceTimersByTimeAsync(JOINED_WAIT_MS);
    expect((await all).map(of => of?.('29'))).toEqual([3, undefined, undefined]);
    expect(asked).toBe(1);
  });

  it('the recorder’s own run joins them', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const s = storage(files), run = (at: number) => recorder.scheduled({ scheduledTime: at } as ScheduledEvent, { ...s.env(), ARCHIVE_SHARD: 'live-v2' });
    await run(AT - 60_000);
    expect(s.live.has(ROUTE_MODES_KEY)).toBe(false);
    await run(AT);
    expect(JSON.parse(s.live.get(ROUTE_MODES_KEY)!)).toMatchObject({ at: AT, agencies: { ttc: files.ttc.routeModes } });
  });

  it('a new map shows after the next join and the hour each isolate keeps', async () => {
    const s = storage(files);
    await joinModesRun(feeds, s.env(), AT);
    await routeModeOf(s.env(), 'yrt', AT + 60_000);
    s.studio.set(own('yrt'), JSON.stringify({ routeModes: { '1': 0 } }));
    await joinModesRun(feeds, s.env(), AT + 3_600_000);
    expect((await routeModeOf(s.env(), 'yrt', AT + 30 * 60_000))?.('1')).toBe(3);
    expect((await routeModeOf(s.env(), 'yrt', AT + 62 * 60_000))?.('1')).toBe(0);
  });
});

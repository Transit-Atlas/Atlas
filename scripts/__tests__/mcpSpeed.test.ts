import '../../src/test/savedReads';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLiveFilesSource } from '../../local-api/liveFiles';
import { SPEED_FILE_SCHEMA, speedFileName, speedNetworkFile, speedNetworkFileName, type SpeedFile, type SpeedFileStretch } from '../../shared/liveSpeed';
import { SPEED_LIST_DEFAULT } from '../../shared/rules/limits';
import { SPEED_MINIMUMS } from '../../shared/rules/live';

// CIV-4073: route_speed and network_slow_spots read Live's Speed files and rank them through shared/liveSpeedRank.ts.
const kmh = (am: number | null, mid: number | null, pm: number | null, eve: number | null) => ({ amPeak: am, midday: mid, pmPeak: pm, evening: eve });
const trips = (n: number) => ({ amPeak: n, midday: n, pmPeak: n, evening: n });
function stretch(from: string, to: string, speeds: ReturnType<typeof kmh>, extra: Partial<SpeedFileStretch> = {}): SpeedFileStretch {
  return { fromStopId: from, toStopId: to, fromName: `${from} St`, toName: `${to} St`, directionId: 0, metres: 812.4, kmh: speeds, trips: trips(20), weekdays: 10, totalTrips: 80, coordinates: [], ...extra };
}
// CIV-4234: the lists leave out stretches at a line end, so each fixture gets one stretch into its first stop and one out of
// its last, per direction, and the stretches a test ranks sit between them.
function withLineEnds(stretches: SpeedFileStretch[]): SpeedFileStretch[] {
  const pads: SpeedFileStretch[] = [];
  for (const d of new Set(stretches.map(s => s.directionId))) {
    const own = stretches.filter(s => s.directionId === d);
    const from = new Set(own.map(s => s.fromStopId)), to = new Set(own.map(s => s.toStopId));
    for (const f of from) if (!to.has(f)) pads.push(stretch(`first${d}`, f, kmh(1, 1, 1, 1), { directionId: d }));
    for (const t of to) if (!from.has(t)) pads.push(stretch(t, `last${d}`, kmh(1, 1, 1, 1), { directionId: d }));
  }
  return [...stretches, ...pads];
}
function file(route: string, stretches: SpeedFileStretch[]): SpeedFile {
  return { schema: SPEED_FILE_SCHEMA, agency: 'ttc', route, generatedAt: '2026-12-04T00:00:00Z', timeZone: 'America/Toronto', dates: ['2026-11-23', '2026-11-24', '2026-12-03'], directionLabels: { 0: 'to Kipling' }, stretches: withLineEnds(stretches) };
}

let reads = 0;
async function setup(files: SpeedFile[], { network = true, titles = {} as Record<string, string> } = {}) {
  const data = await import('../../mcp/atlasData');
  const { memoryStore } = await import('../../shared/mcpMemoryStore');
  data.useStore(memoryStore({ catalog: [{ slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', lastFeedExpiry: '20271231' }, { slug: 'kingston', name: 'Kingston Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { ttc: { shortName: 'TTC', parentAgency: null } }, files: {} }));
  const texts = new Map(files.map(f => [speedFileName(f.agency, f.route), JSON.stringify(f)]));
  texts.set('ttc-7-segments.json', '{}');
  if (network && files.length) texts.set(speedNetworkFileName('ttc'), JSON.stringify(speedNetworkFile('ttc', files, r => titles[r])));
  reads = 0;
  setLiveFilesSource({ list: async () => [...texts.keys()], read: async n => { reads++; return texts.get(n) ?? null; }, stamp: async () => 'run1' });
  return (await import('../../mcp/tools')).handlers;
}
beforeEach(() => { delete process.env.LIVE_SEGMENTS_DIR; });
afterEach(() => setLiveFilesSource(null));

describe('slowest stretches leave out a line end (CIV-4234, #2199)', () => {
  it('reads a line end from the stretches, per direction', async () => {
    const { lineEndStops } = await import('../../shared/liveSpeedRank');
    const ends = lineEndStops([stretch('A', 'B', kmh(1, 1, 1, 1)), stretch('B', 'C', kmh(1, 1, 1, 1)), stretch('C', 'B', kmh(1, 1, 1, 1), { directionId: 1 })]);
    expect([...ends].sort()).toEqual(['0|A', '0|C', '1|B', '1|C']);
  });
  it('route_speed and network_slow_spots leave out any stretch touching a line end, at any speed, and say why', async () => {
    const { STUDIO_LIVE_PENDING } = await import('../../shared/liveWording');
    // Raw stretches, not file(): A and D are this line's ends; A to B is the slowest, and still left out.
    const raw = { ...file('7', []), stretches: [stretch('A', 'B', kmh(2, 2, 2, 2)), stretch('B', 'C', kmh(9, 9, 9, 9)), stretch('C', 'D', kmh(3, 3, 3, 3))] };
    const h = await setup([raw]);
    const route = await h.route_speed({ agency: 'TTC', route: '7' }) as { slowest: Array<Record<string, unknown>>; stretches: Record<string, number>; lineEnds: string };
    expect(route.slowest.map(s => s.from)).toEqual(['B St']);
    expect(route.stretches).toMatchObject({ total: 3, withFigure: 1, atLineEnds: 2 });
    expect(route.lineEnds).toBe(STUDIO_LIVE_PENDING.slowestLineEndNote);
    const net = await h.network_slow_spots({ agency: 'TTC' }) as { slowest: Array<Record<string, unknown>>; lineEnds: string };
    expect(net.slowest.map(s => s.from)).toEqual(['B St']);
    expect(net.lineEnds).toBe(STUDIO_LIVE_PENDING.slowestLineEndNote);
  });
});

describe('route_speed (CIV-4073)', () => {
  it("ranks a route's stretches slowest first, each at its slowest part of the day", async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15.5, 12.1, 20)), stretch('B', 'C', kmh(9.4, 11, 10, null)), stretch('C', 'D', kmh(25, 24, 23, 26))])]);
    const res = await h.route_speed({ agency: 'TTC', route: '7' }) as { slowest: Array<Record<string, unknown>>; weekdays: unknown; stretches: unknown };
    expect(res.slowest.map(s => s.from)).toEqual(['B St', 'A St', 'C St']);
    expect(res.slowest[0]).toMatchObject({ direction: 'to Kipling', to: 'C St', kmh: 9.4, trips: 20, metres: 812, partOfDay: expect.stringMatching(/^AM peak/i) });
    expect(res.weekdays).toEqual({ count: 3, from: '2026-11-23', to: '2026-12-03' });
    expect(res.stretches).toEqual({ total: 5, withFigure: 3, withoutFigure: 0, atLineEnds: 2 });
  });

  it('gives one part of the day when asked, and says why a stretch has no figure', async () => {
    const h = await setup([file('7', [
      stretch('A', 'B', kmh(18, 15.5, 12.1, 20)),
      stretch('B', 'C', kmh(9.4, 11, null, null)),
      stretch('C', 'D', kmh(null, null, null, null), { notMeasured: 'weekdays', weekdays: 3 }),
    ])]);
    const res = await h.route_speed({ agency: 'TTC', route: '7', period: 'PM Peak' }) as { slowest: Array<Record<string, unknown>>; withoutFigure: Array<Record<string, unknown>> };
    expect(res.slowest).toHaveLength(1);
    expect(res.slowest[0]).toMatchObject({ from: 'A St', kmh: 12.1, partOfDay: expect.stringMatching(/^PM peak/i) });
    expect(res.withoutFigure.map(s => s.why)).toEqual([
      `fewer than ${SPEED_MINIMUMS.tripsPerSlot} recorded trips in this part of the day`,
      `recorded on fewer than ${SPEED_MINIMUMS.weekdays} weekdays`,
    ]);
  });

  it('lists the default number of stretches and says how many more there are', async () => {
    const many = Array.from({ length: SPEED_LIST_DEFAULT + 3 }, (_, i) => stretch(`S${i}`, `S${i + 1}`, kmh(10 + i, null, null, null)));
    const h = await setup([file('7', many)]);
    const res = await h.route_speed({ agency: 'TTC', route: '7' }) as { slowest: unknown[]; more: string };
    expect(res.slowest).toHaveLength(SPEED_LIST_DEFAULT);
    expect(res.more).toMatch(/^3 more/);
  });

  it("names the routes it has when the one asked for isn't among them", async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 12, 20))]), file('29', [])]);
    expect(await h.route_speed({ agency: 'TTC', route: '504' })).toMatchObject({ speed: null, routesWithFigures: ['7', '29'] });
  });

  it('says Atlas has no speed figures for an agency with no Speed files', async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 12, 20))])]);
    expect(await h.route_speed({ agency: 'Kingston Transit', route: '1' })).toMatchObject({ speed: null, note: expect.stringMatching(/Kingston Transit.*(no speed figures|doesn’t record)/) });
  });

  it('names the weekdays left out for bad recordings, in the Live pages\' words, and says nothing without them', async () => {
    const withLeftOut = { ...file('7', [stretch('A', 'B', kmh(18, 15, 12, 20))]), leftOutDates: ['2026-11-27'] };
    const h = await setup([withLeftOut]);
    expect((await h.route_speed({ agency: 'TTC', route: '7' }) as { leftOutDays?: string }).leftOutDays).toBe('Excluding Nov 27');
    expect((await h.network_slow_spots({ agency: 'TTC' }) as { leftOutDays?: string }).leftOutDays).toBe('Excluding Nov 27');
    const plain = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 12, 20))])]);
    expect((await plain.route_speed({ agency: 'TTC', route: '7' }) as { leftOutDays?: string }).leftOutDays).toBeUndefined();
    expect((await plain.network_slow_spots({ agency: 'TTC' }) as { leftOutDays?: string }).leftOutDays).toBeUndefined();
  });

  it('never gives stuck time (M4), even if a file carries it', async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 12, 20), { stuckSec: kmh(30, 40, 50, 10) } as never)])]);
    expect(JSON.stringify(await h.route_speed({ agency: 'TTC', route: '7' }))).not.toMatch(/stuck/i);
  });
});

describe('network_slow_spots (CIV-4073)', () => {
  it("ranks stretches across routes from the one network file, slowest first, with each stretch's route", async () => {
    const h = await setup([
      file('7', [stretch('A', 'B', kmh(18, 15, 14, 20)), stretch('B', 'C', kmh(30, 30, 30, 30))]),
      file('29', [stretch('X', 'Y', kmh(8.2, 9, 10, 11))]),
    ], { titles: { 29: '29 Dufferin' } });
    const res = await h.network_slow_spots({ agency: 'TTC', limit: 2 }) as { slowest: Array<Record<string, unknown>>; routesWithFigures: number; stretchesWithFigure: number };
    expect(res.slowest.map(s => [s.route, s.name, s.from, s.kmh])).toEqual([['29', '29 Dufferin', 'X St', 8.2], ['7', undefined, 'A St', 14]]);
    expect(res.slowest[0]).toMatchObject({ direction: 'to Kipling', partOfDay: expect.stringMatching(/^AM peak/i) });
    expect(res).toMatchObject({ routesWithFigures: 2, stretchesWithFigure: 3 });
    expect(reads).toBe(1);
  });

  it('ranks one part of the day when asked', async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 14, 20))]), file('29', [stretch('X', 'Y', kmh(8.2, 16, 10, 11))])]);
    const res = await h.network_slow_spots({ agency: 'TTC', period: 'Midday' }) as { slowest: Array<Record<string, unknown>> };
    expect(res.slowest.map(s => [s.route, s.kmh])).toEqual([['7', 15], ['29', 16]]);
  });

  it('points to route_speed when the agency has route files but no network file yet', async () => {
    const h = await setup([file('7', [stretch('A', 'B', kmh(18, 15, 14, 20))])], { network: false });
    expect(await h.network_slow_spots({ agency: 'TTC' })).toMatchObject({ speed: null, note: expect.stringMatching(/route_speed/) });
  });

  it('says Atlas has no speed figures for an agency with no Speed files', async () => {
    const h = await setup([]);
    expect(await h.network_slow_spots({ agency: 'TTC' })).toMatchObject({ speed: null, note: expect.stringMatching(/no speed figures|does not record/) });
  });
});

// #2239 (CIV-4377): Hamilton's Speed files are named by Live's route ids ("5789" is the 11 Parkdale, "5780" the 10 B-Line);
// the tools take and give the rider-facing route, as every other tool does, and still take the id.
describe('speed tools name routes as riders do (#2239)', () => {
  async function hamilton() {
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'hsr', name: 'Hamilton Street Railway', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { hsr: { shortName: 'HSR', parentAgency: null } }, files: {} });
    data.useStore({ ...base, routeNames: async (slug: string) => (slug === 'hsr' ? [['5789', '11', 'Parkdale', 'bus'], ['5780', '10', 'B-Line', 'bus']] : null) } as never);
    const files = [{ ...file('5789', [stretch('A', 'B', kmh(18, 15, 14, 20))]), agency: 'hsr' }, { ...file('5780', [stretch('X', 'Y', kmh(8.2, 9, 10, 11))]), agency: 'hsr' }];
    const texts = new Map<string, string>(files.map(f => [speedFileName('hsr', f.route), JSON.stringify(f)]));
    texts.set(speedNetworkFileName('hsr'), JSON.stringify(speedNetworkFile('hsr', files)));
    setLiveFilesSource({ list: async () => [...texts.keys()], read: async n => texts.get(n) ?? null, stamp: async () => 'run1' });
    return (await import('../../mcp/tools')).handlers;
  }

  it('route_speed takes route 10 and gives its name; the id still works', async () => {
    const h = await hamilton();
    const res = await h.route_speed({ agency: 'Hamilton Street Railway', route: '10' }) as { route: string; name: string; slowest: Array<Record<string, unknown>> };
    expect(res.route).toBe('10');
    expect(res.name).toMatch(/10/);
    expect(res.slowest[0]).toMatchObject({ from: 'X St' });
    expect(await h.route_speed({ agency: 'Hamilton Street Railway', route: '5789' })).toMatchObject({ route: '11' });
  });

  it('a route with no figures is never answered with another route whose number contains it (#2322: 29 is not the 929)', async () => {
    const data = await import('../../mcp/atlasData');
    const { memoryStore } = await import('../../shared/mcpMemoryStore');
    const base = memoryStore({ catalog: [{ slug: 'hsr', name: 'Hamilton Street Railway', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { hsr: { shortName: 'HSR', parentAgency: null } }, files: {} });
    data.useStore({ ...base, routeNames: async (slug: string) => (slug === 'hsr' ? [['r29', '29', 'Dufferin', 'bus'], ['r929', '929', 'Dufferin Express', 'bus']] : null) } as never);
    const f = { ...file('r929', [stretch('A', 'B', kmh(18, 15, 14, 20))]), agency: 'hsr' };
    const texts = new Map<string, string>([[speedFileName('hsr', 'r929'), JSON.stringify(f)], [speedNetworkFileName('hsr'), JSON.stringify(speedNetworkFile('hsr', [f]))]]);
    setLiveFilesSource({ list: async () => [...texts.keys()], read: async n => texts.get(n) ?? null, stamp: async () => 'run1' });
    const h = (await import('../../mcp/tools')).handlers;
    expect(await h.route_speed({ agency: 'Hamilton Street Railway', route: '29' })).toMatchObject({ speed: null });
    expect(await h.route_speed({ agency: 'Hamilton Street Railway', route: '929' })).toMatchObject({ route: '929' });
  });

  it("lists the routes it has by their riders' names", async () => {
    const h = await hamilton();
    const res = await h.route_speed({ agency: 'Hamilton Street Railway', route: '99' }) as { routesWithFigures: string[] };
    expect(res.routesWithFigures.join(' ')).not.toMatch(/57\d\d/);
    expect(res.routesWithFigures).toHaveLength(2);
  });

  it('network_slow_spots gives each stretch its rider-facing route', async () => {
    const h = await hamilton();
    const res = await h.network_slow_spots({ agency: 'Hamilton Street Railway' }) as { slowest: Array<{ route: string; name?: string }> };
    expect(res.slowest.map(s => s.route)).toEqual(['10', '11']);
    expect(res.slowest.every(s => s.name && !/57\d\d/.test(s.name))).toBe(true);
  });
});

/**
 * CIV-5866 slice 3: route_speed listed only the slowest stretches, cut at the limit (50 at most), so the fastest
 * figure was unreachable where a route has more stretches with a figure than the limit (TTC 501 Queen: 115 total
 * stretches, 103 with a figure, slowest list only). The answer now gives the overall slowest and fastest stretch
 * speeds over every stretch with a figure, and says "slowest N of M stretches" beside the list (CIV-5849), at any
 * limit. Route 501 here runs 5..65 km/h over 61 stretches; the two at the line ends are left out of the ranking,
 * leaving 59 with figures, 6..64 km/h.
 */
import { describe, expect, it, vi } from 'vitest';
import { LIVE_PERIOD_KEYS } from '../shared/rules/periods';
import { SPEED_LIST_MAX } from '../shared/rules/limits';

const agency = { slug: 'ttc', name: 'Toronto Transit Commission', lastFeedExpiry: '20271231' };
const everyPeriod = (v: number | null) => Object.fromEntries(LIVE_PERIOD_KEYS.map(k => [k, v]));
const stretch = (i: number, kmh: number | null) => ({
  directionId: 0, fromStopId: `s${i}`, toStopId: `s${i + 1}`, fromName: `Stop ${i}`, toName: `Stop ${i + 1}`,
  metres: 500, kmh: everyPeriod(kmh), trips: everyPeriod(40), weekdays: 5, totalTrips: 240,
  ...(kmh == null ? { notMeasured: 'trips' as const } : {}), coordinates: [],
});
const speedFile = (route: string, stretches: ReturnType<typeof stretch>[]) => ({
  schema: 1, agency: 'ttc', route, generatedAt: '2026-12-14T00:00:00Z', timeZone: 'America/Toronto',
  dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'],
  directionLabels: { '0': 'Eastbound' }, stretches,
});
const FILES = vi.hoisted(() => new Map<string, string>());
FILES.set('ttc-501-speed.json', JSON.stringify(speedFile('501', Array.from({ length: 61 }, (_, i) => stretch(i, 5 + i)))));
FILES.set('ttc-29-speed.json', JSON.stringify(speedFile('29', Array.from({ length: 4 }, (_, i) => stretch(i, 10 + i * 10)))));
FILES.set('ttc-7-speed.json', JSON.stringify(speedFile('7', Array.from({ length: 4 }, (_, i) => stretch(i, null)))));

vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
  routeIdNames: async () => new Map([
    ['501', { name: '501', longName: 'Queen', mode: 'Streetcar' }],
    ['29', { name: '29', longName: 'Dufferin', mode: 'Bus' }],
    ['7', { name: '7', longName: 'Bathurst', mode: 'Streetcar' }],
  ]),
}));
vi.mock('../local-api/liveFiles', () => ({
  liveFiles: () => ({
    list: async () => [...FILES.keys()],
    read: async (name: string) => FILES.get(name) ?? null,
    stamp: async () => null,
  }),
}));

const { speedHandlers } = await import('./speedTools');
const ask = (args: Record<string, unknown>) => speedHandlers.route_speed({ agency: 'TTC', ...args }) as Promise<Record<string, any>>;

describe('route_speed overall range (CIV-5866)', () => {
  it('the fastest stretch speed is reachable past the limit, with slowest N of M beside the list', async () => {
    const res = await ask({ route: '501', limit: 10 });
    expect(res.stretches).toMatchObject({ total: 61, withFigure: 59 });
    expect(res.slowest).toHaveLength(10);
    expect(res.slowest.at(-1).kmh).toBe(15);
    expect(res.overallSpeedRange).toMatchObject({ slowestKmh: 6, fastestKmh: 64 });
    expect(res.overallSpeedRange.fastestStretch).toMatchObject({ from: 'Stop 59', to: 'Stop 60', kmh: 64 });
    expect(res.overallSpeedRange.slowestStretch).toMatchObject({ from: 'Stop 1', to: 'Stop 2', kmh: 6 });
    expect(res.slowestShown).toContain('slowest 10 of 59 stretches');
    expect(res.more).toContain('49 more stretches with a figure');
  });

  it('at the maximum limit the range still spans every stretch with a figure', async () => {
    const res = await ask({ route: '501', limit: SPEED_LIST_MAX });
    expect(res.slowest).toHaveLength(SPEED_LIST_MAX);
    expect(res.overallSpeedRange.fastestKmh).toBe(64);
    expect(res.slowestShown).toContain(`slowest ${SPEED_LIST_MAX} of 59 stretches`);
  });

  it('a limit over the maximum is clamped and the range still reaches the fastest stretch', async () => {
    const res = await ask({ route: '501', limit: 500 });
    expect(res.slowest).toHaveLength(SPEED_LIST_MAX);
    expect(res.overallSpeedRange.fastestKmh).toBe(64);
    expect(res.limitNote).toMatch(/limit 500 is more than the most/);
  });

  it('every stretch listed says so, slowest to fastest', async () => {
    const res = await ask({ route: '29' });
    expect(res.stretches.withFigure).toBe(2);
    expect(res.slowest).toHaveLength(2);
    expect(res.overallSpeedRange).toMatchObject({ slowestKmh: 20, fastestKmh: 30 });
    expect(res.slowestShown).toBe('slowest 2 of 2 stretches with a figure are listed in slowest, slowest first: every stretch with a figure is listed, slowest to fastest (see overallSpeedRange).');
    expect(res.more).toBeUndefined();
  });

  it('no stretch with a figure gives no range to relay', async () => {
    const res = await ask({ route: '7' });
    expect(res.stretches.withFigure).toBe(0);
    expect(res.slowest).toEqual([]);
    expect(res.overallSpeedRange).toBeUndefined();
    expect(res.slowestShown).toBeUndefined();
  });
});

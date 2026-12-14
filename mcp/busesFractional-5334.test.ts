/**
 * CIV-5334 (Ryan, 2026-12-12: "do planners schedule 7.5 mins etc"; settled under accuracy first): buses_needed takes a
 * target in minutes and seconds, 7.5 or 7:30, works it out from the group's vehicle-minutes like any other target, and
 * still names the map tier from the shared rule. A file built before the vehicle-minutes has no figure for it and says so.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { STUDIO_MINUTES, parseStudioTarget, vehiclesAtMinutes } from '../shared/studioVehicles';
import { publicTierOf } from '../shared/rules/frequency';
import { headwayEvery, headwayEveryToSecond } from '../shared/headwayText';

const every = (vm: number) => Object.fromEntries(STUDIO_MINUTES.map(m => [m, vehiclesAtMinutes(vm, m)]));
const group = (routes: string[], vm: number, withMinutes = true) => ({ routes, scheduled: 15, implied: 15, runningMin: 60, layoverMin: 10, atTarget: every(vm), ...(withMinutes ? { vehicleMinutes: vm } : {}) });
const store = (groups: unknown[]) => data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] as never }, vehicles: { fixture: { feed: 'f.zip', referenceDate: '20261202', periods: { midday: groups } } as never } } as never));
type Out = { answer?: string; warning?: string; mapTier?: string; groups?: Array<{ neededAt: Record<string, number> }>; agencyTotal?: { neededAt: Record<string, number> } };
const ask = (args: Record<string, unknown>) => handlers.buses_needed({ agency: 'Fixture Transit', period: 'midday', ...args }) as Promise<Out>;

describe('buses_needed in minutes and seconds (CIV-5334)', () => {
  it('reads 7.5 and 7:30 as the same target, to the second, and nothing outside the range', () => {
    expect(parseStudioTarget(7.5)).toBe(7.5);
    expect(parseStudioTarget('7:30')).toBe(7.5);
    expect(parseStudioTarget('7.5')).toBe(7.5);
    expect(parseStudioTarget('7:20')).toBeCloseTo(7 + 1 / 3);
    for (const bad of ['7:60', '0:30', '61', 'soon', -2]) expect(parseStudioTarget(bad)).toBeNull();
  });

  it('prices 7.5 and 7:30 alike, for the route and the total, and colours it by the shared tier', async () => {
    store([group(['29'], 130.4), group(['2'], 70.2)]);
    for (const asked of [7.5, '7:30']) {
      const out = await ask({ route: '29', every: asked });
      expect(out.groups![0].neededAt).toEqual({ [headwayEveryToSecond(7.5)]: Math.ceil(130.4 / 7.5) });
      expect(out.agencyTotal!.neededAt).toEqual({ [headwayEveryToSecond(7.5)]: Math.ceil(130.4 / 7.5) + Math.ceil(70.2 / 7.5) });
      expect(out.mapTier).toBe(headwayEvery(publicTierOf(7.5)!));
    }
  });

  it('writes a target a tenth of a minute would round in minutes and seconds', async () => {
    store([group(['29'], 130.4)]);
    expect(headwayEveryToSecond(7 + 1 / 3)).toBe('every 7:20 min');
    expect(Object.keys((await ask({ route: '29', every: '7:20' })).groups![0].neededAt)).toEqual(['every 7:20 min']);
  });

  it('a file built before the vehicle-minutes has no figure for 7.5, never a nearby whole minute, but still prices 9', async () => {
    store([group(['29'], 130.4, false)]);
    const out = await ask({ route: '29', every: 7.5 });
    expect(out.groups![0].neededAt).toEqual({});
    expect(out.warning).toMatch(/doesn't have a figure yet for the vehicles needed for every 7\.5 min/);
    expect((await ask({ route: '29', every: 9 })).groups![0].neededAt).toEqual({ [headwayEvery(9)]: Math.ceil(130.4 / 9) });
  });
});

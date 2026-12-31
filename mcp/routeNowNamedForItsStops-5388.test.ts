/**
 * CIV-5388 (Transit-Atlas/Atlas-Internal#1610): route_now headed the TTC 29's stops "to Exhibition (Princes' Gates)" while
 * they end at Dufferin Gate, the pattern most of its buses run. nowDirections had been fixed, but route_now and stop_now hand
 * it the Live map's names (each direction's longest shape), which skipped the fix. These ask the tools themselves.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import * as data from './atlasData';

// Thu, Dec 3, 2026, 3 AM in Toronto: overnight has no scheduled gaps, so stop_now has no stop card row to name a side from.
const NOW = Date.UTC(2026, 11, 3, 8) / 1000;
type Row = { directionId: number; headsign: string; stopOrder: string[] } & Record<string, unknown>;
const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Row }> };
const all = FIXTURE.features.map(f => f.properties);
const gate = all.find(p => /Dufferin Gate/.test(p.headsign))!, princes = all.find(p => /Princes/.test(p.headsign))!;
const stopIds = [...new Set(all.flatMap(p => p.stopOrder))];
const at = new Map(stopIds.map((id, i) => [id, [-79.45, 43.6 + i * 0.004] as [number, number]]));
const AGENCY = { slug: 'ttc', name: 'Toronto Transit Commission', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const vehicles = [{ id: '8001', r: '29', d: 0, lat: at.get(gate.stopOrder[3])![1], lon: -79.45, t: NOW - 20 }];
const live = vi.hoisted(() => ({ arrivals: [] as Array<{ route: string; epoch: number }> }));

vi.mock('./liveNowData', () => ({ nowSec: () => NOW, nowSource: () => ({ snapshots: async () => [{ capturedAt: NOW - 20, vehicles }] }) }));
vi.mock('./liveStopData', () => ({ readLiveVehicles: async () => null, readLiveStop: async () => live }));
vi.mock('../local-api/liveFiles', () => ({ liveFiles: () => ({ read: async () => null }) }));
const { liveNowHandlers } = await import('./liveNowTools');

/** The route's rows with these day's trips on the two southbound patterns; the Live map names the direction by its longest. */
function store(trips: { gate: number; princes: number }) {
  const lines = all.map(p => ({
    geometry: { type: 'LineString', coordinates: p.stopOrder.map(id => at.get(id)!) as unknown as [number, number] },
    properties: { ...p, routeId: '29', departuresInDay: p === gate ? trips.gate : p === princes ? trips.princes : 50 },
  }));
  const stops = stopIds.map(id => ({ geometry: { type: 'Point', coordinates: at.get(id)! }, properties: { stopId: id, stopName: `Stop ${id}`, routeIds: ['29'] } }));
  data.useStore(memoryStore({ catalog: [AGENCY], meta: { ttc: { shortName: 'TTC', parentAgency: null } }, files: { ttc: JSON.parse(JSON.stringify([...lines, ...stops])) } }));
}
const southbound = async () => ((await liveNowHandlers.route_now({ agency: 'TTC', route: '29' })) as { directions: Array<{ direction: string; stopsInOrder: string[] }> }).directions[0];
const lastStop = (p: Row) => `Stop ${p.stopOrder.at(-1)}`;

describe("a direction's name and its stops are the same branch (CIV-5388)", () => {
  beforeEach(() => { live.arrivals = []; });

  it('route_now heads the Dufferin Gate stops "to Exhibition (Dufferin Gate)"', async () => {
    store({ gate: 90, princes: 20 });
    const d = await southbound();
    expect(d.stopsInOrder.at(-1)).toBe(lastStop(gate));
    expect(d.direction).toBe('to Exhibition (Dufferin Gate)');
  });

  it("and names Princes' Gates where most buses go there", async () => {
    store({ gate: 20, princes: 90 });
    const d = await southbound();
    expect(d.stopsInOrder.at(-1)).toBe(lastStop(princes));
    expect(d.direction).toBe("to Exhibition (Princes' Gates)");
  });

  it("stop_now names a stop only the Princes' Gates buses reach for them, and the stops both share for the pattern most run", async () => {
    store({ gate: 90, princes: 20 });
    live.arrivals = [{ route: '29', epoch: NOW + 300 }];
    const towards = async (id: string) => {
      const r = await liveNowHandlers.stop_now({ agency: 'TTC', stop: `Stop ${id}` }) as { sides: Array<{ routes: Array<{ towards: string }> }> };
      return r.sides[0].routes[0].towards;
    };
    const beyond = princes.stopOrder.at(-1)!;
    expect(gate.stopOrder).not.toContain(beyond);
    expect(await towards(beyond)).toBe("to Exhibition (Princes' Gates)");
    expect(await towards(gate.stopOrder.at(-1)!)).toBe('to Exhibition (Dufferin Gate)');
  });
});

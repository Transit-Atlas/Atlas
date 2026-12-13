/**
 * CIV-5386 (Atlas-Internal#1659, stress3 W41: "how many of the TTC's AM-peak vehicles are streetcars"): buses_needed's agency
 * total carries a split by mode, from the groups' own modes (the map's mode list, never retyped), each group in one row, so the
 * rows add up to the total and nobody adds routes up by hand. One mode: no split.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { STUDIO_MINUTES, fleetPartsByMode } from '../shared/studioVehicles';
import { ROUTE_TYPE } from '../shared/rules/modes';
import { modeLabel } from '../shared/modes';
import { MODE_VEHICLES } from '../shared/modeVehicles';
import { headwayEvery } from '../shared/headwayText';

const every = (fn: (m: number) => number) => Object.fromEntries(STUDIO_MINUTES.map(m => [m, fn(m)]));
const group = (routes: string[], modes: number[] | undefined, scheduled: number, implied: number, per: number) => ({ routes, ...(modes ? { modes } : {}), scheduled, implied, runningMin: 60, layoverMin: 10, atTarget: every(m => Math.ceil(per / m)) });
const BUS = ROUTE_TYPE.BUS, TRAM = ROUTE_TYPE.TRAM, SUBWAY = ROUTE_TYPE.SUBWAY;
const groups = [group(['29'], [BUS], 15, 17, 130), group(['504', '505'], [TRAM], 30, 33, 300), group(['2'], [BUS], 4, 5, 70), group(['1'], [SUBWAY], 50, 52, 500)];
const store = (gs: unknown[]) => data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] as never }, vehicles: { fixture: { feed: 'f.zip', referenceDate: '20261202', periods: { amPeak: gs } } as never } }));
type Row = { modes: string[]; vehicles: string; groups: number; routes: number; scheduledNow: number; neededAtCurrentFrequency: number; neededAt: Record<string, number> };
type Out = { agencyTotal?: { scheduledNow: number; neededAtCurrentFrequency: number; neededAt: Record<string, number>; byMode?: Row[]; byModeNote?: string } };
const ask = () => handlers.buses_needed({ agency: 'Fixture Transit', period: 'AM peak' }) as Promise<Out>;

describe('buses_needed agency total by mode (CIV-5386)', () => {
  it('splits the total by mode, each row the groups of that mode, and the rows add up to the total', async () => {
    store(groups);
    const t = (await ask()).agencyTotal!;
    const streetcars = t.byMode!.find(r => r.modes[0] === modeLabel(TRAM))!;
    expect(streetcars).toMatchObject({ vehicles: MODE_VEHICLES[TRAM], groups: 1, routes: 2, scheduledNow: 30, neededAtCurrentFrequency: 33 });
    expect(streetcars.neededAt[headwayEvery(10)]).toBe(30);
    const buses = t.byMode!.find(r => r.modes[0] === modeLabel(BUS))!;
    expect(buses).toMatchObject({ vehicles: MODE_VEHICLES[BUS], groups: 2, routes: 2, scheduledNow: 19, neededAtCurrentFrequency: 22 });
    for (const key of ['scheduledNow', 'neededAtCurrentFrequency'] as const) expect(t.byMode!.reduce((n, r) => n + r[key], 0)).toBe(t[key]);
    for (const at of Object.keys(t.neededAt)) expect(t.byMode!.reduce((n, r) => n + r.neededAt[at], 0)).toBe(t.neededAt[at]);
    expect(t.byModeNote).toMatch(/never add routes up yourself/);
  });

  it('gives no split for a one-mode agency', async () => {
    store(groups.filter(g => g.modes?.[0] === BUS));
    expect((await ask()).agencyTotal!.byMode).toBeUndefined();
  });

  it('puts a group whose routes run two modes in one row of its own, never in both', () => {
    const parts = fleetPartsByMode([group(['A'], [BUS], 1, 1, 10), group(['B', 'C'], [TRAM, BUS], 2, 2, 10)] as never, () => []);
    expect(parts.map(p => p.groups.length)).toEqual([1, 1]);
    expect(parts[1].modes.sort()).toEqual([BUS, TRAM].sort());
  });

  it('reads a group without modes (a file built before) from its routes', () => {
    const parts = fleetPartsByMode([group(['A'], undefined, 1, 1, 10)] as never, () => [SUBWAY]);
    expect(parts[0].modes).toEqual([SUBWAY]);
  });
});

/**
 * CIV-5234 (Ryan, 2026-12-12, picked 1: "if a planner is changing service (or mocking it) in Studio then we arne't going to say
 * "no you can't do every 9 minutes" if they want to"): buses_needed prices any whole minute on any day, and names the map tier a
 * typed target would be drawn in from the map's own rule, never a retyped list. A file built before has no figure and says so.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { STUDIO_MINUTES } from '../shared/studioVehicles';
import { publicTierOf } from '../shared/rules/frequency';
import { headwayEvery } from '../shared/headwayText';

const every = (fn: (m: number) => number) => Object.fromEntries(STUDIO_MINUTES.map(m => [m, fn(m)]));
const group = (routes: string[], scheduled: number, atTarget: Record<number, number>) => ({ routes, scheduled, implied: scheduled, runningMin: 60, layoverMin: 10, atTarget });
const fullGroups = [group(['29'], 15, every(m => Math.ceil(130 / m))), group(['2'], 4, every(m => Math.ceil(70 / m)))];
const sat = [group(['29'], 6, every(m => Math.ceil(50 / m))), group(['2'], 2, every(m => Math.ceil(30 / m)))];
const store = (vehicles: unknown) => data.useStore(memoryStore({ catalog: [{ slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', lastFeedExpiry: '20271231' }] as never, meta: { fixture: { shortName: 'FX', parentAgency: null } }, files: { fixture: [] as never }, vehicles: { fixture: vehicles as never } }));
type Out = { answer?: string; warning?: string; day?: string; mapTier?: string; mapTierNote?: string; groups?: Array<{ neededAt: Record<string, number> }>; agencyTotal?: { neededAt: Record<string, number> } };
const ask = (args: Record<string, unknown>) => handlers.buses_needed({ agency: 'Fixture Transit', period: 'midday', ...args }) as Promise<Out>;

describe('buses_needed any whole-minute target (CIV-5234)', () => {
  const file = { feed: 'f.zip', referenceDate: '20261202', periods: { midday: fullGroups }, days: { Saturday: { midday: sat }, Sunday: { midday: [] } } };

  it('prices every 9, the route and the agency total, and says the map tier it is drawn in', async () => {
    store(file);
    const out = await ask({ route: '29', every: 9 });
    expect(out.groups![0].neededAt).toEqual({ [headwayEvery(9)]: Math.ceil(130 / 9) });
    expect(out.agencyTotal!.neededAt).toEqual({ [headwayEvery(9)]: Math.ceil(130 / 9) + Math.ceil(70 / 9) });
    expect(out.mapTier).toBe(headwayEvery(publicTierOf(9)!));
    expect(out.mapTierNote).toContain(headwayEvery(9));
  });

  it('a preset target needs no map-tier note', async () => {
    store(file);
    expect((await ask({ route: '29', every: 15 })).mapTier).toBeUndefined();
  });

  it('reads Saturday from its own rows, and says a day the file was built without has no figure', async () => {
    store(file);
    expect((await ask({ route: '29', every: 9, day: 'Saturday' })).groups![0].neededAt[headwayEvery(9)]).toBe(Math.ceil(50 / 9));
    expect((await ask({ route: '29', every: 9, day: 'Saturday' })).day).toContain('Saturday');
    store({ ...file, days: undefined });
    const none = await ask({ route: '29', every: 9, day: 'Sunday' });
    expect(none.answer).toMatch(/doesn't have Sunday/);
    expect(none.groups).toBeUndefined();
    expect((await ask({ every: 9, day: 'Sunday' })).answer).toMatch(/doesn't have Sunday/);
  });

  it('a file with only the five presets says it has no figure for every 9, never a nearby preset', async () => {
    store({ feed: 'f.zip', referenceDate: '20261202', periods: { midday: [group(['29'], 15, { 10: 13, 15: 9 })] } });
    const out = await ask({ route: '29', every: 9 });
    expect(out.warning).toMatch(/doesn't have a figure yet for the vehicles needed for every 9/);
    expect(out.groups![0].neededAt).toEqual({});
  });

  it('says plainly when the target is not a whole minute in the range', async () => {
    store(file);
    // CIV-5334: 7.5 is now a target; what is out of range or not a time still gets no figure.
    for (const bad of [0, 61, -3, '7:75', 'soon']) expect((await ask({ route: '29', every: bad })).answer).toMatch(/from 1 to 60 minutes/);
  });

  it('takes the tier from the shared rule, never a retyped list', () => {
    expect(readFileSync(join(import.meta.dirname, 'toolHelpers.ts'), 'utf8')).toContain('studioTargetMapTier(every)');
    expect(readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8')).toContain('busesMapTier(every)');
    const shared = readFileSync(join(import.meta.dirname, '../shared/studioVehicles.ts'), 'utf8');
    expect(shared).toMatch(/studioTargetMapTier = \(minutes: number\): number \| null => publicTierOf\(minutes\)/);
    expect(readFileSync(join(import.meta.dirname, 'answerNotes.ts'), 'utf8')).not.toMatch(/10, 15, 20, 30(, | and )60/);
  });
});

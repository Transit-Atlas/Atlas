/**
 * Transit-Atlas/Atlas-Internal#1662 (CIV-5320): route_reliability for York Region Transit's "Viva Yellow" said Atlas doesn't record
 * the route, while "yellow" gave its figures: the Live tools matched the typed route only against Live's own route names. A route
 * typed by its full name is now found with the schedule's matcher (findRoute, as route_frequency and route_now do), then read by
 * the name Live has for it. What already matched, and what Live doesn't record, answer as before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { routeIsRecorded } from '../shared/liveCoverage';
import type { LiveReader } from './liveData';

const agency = { slug: 'yrt', name: 'York Region Transit' };
// The schedule's routes as the store lists them: Viva's lines carry their full name as the long name.
const route = (shortName: string, longName: string | null, routeIds: string[]) => ({ key: shortName, name: shortName, shortName, longName, mode: 'Bus', routeIds });
const schedule = [route('Yellow', 'Viva Yellow', ['yellow']), route('Blue', 'Viva Blue', ['blue']), route('1', 'Yonge', ['1'])];
const asked: string[] = [];
const reader: LiveReader = {
  manifest: async slug => ({ agency: slug, thisWeek: null, lastWeek: null, routes: ['yellow', 'blue', '1'] }),
  ranking: async () => ({ held: [{ route: '99', reason: 'Too few good days.' }], routes: [] } as never),
  route: async (_slug, id) => { asked.push(id); return { routeTitle: `route ${id}`, reliability: { bands: {}, directions: [], weeksComparable: true }, bunching: { bands: {} } } as never; },
  coverage: async () => null,
};

vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
  routeList: async () => schedule,
}));
vi.mock('./liveData', () => ({ liveReader: () => reader }));

const { liveHandlers } = await import('./liveTools');
const ask = (tool: 'route_reliability' | 'route_bunching', r: string) => liveHandlers[tool]({ agency: 'York Region Transit', route: r }) as Promise<Record<string, unknown>>;

describe('Live tools find a route by its full name (#1662)', () => {
  beforeEach(() => { asked.length = 0; });

  it('"Viva Yellow" finds the same Live route as "yellow"', async () => {
    const byName = await ask('route_reliability', 'Viva Yellow');
    const byId = await ask('route_reliability', 'yellow');
    expect(asked).toEqual(['yellow', 'yellow']);
    expect(byName).toEqual(byId);
    expect(byName.live).toBeUndefined();
  });

  it('route_bunching finds "Viva Blue" the same way', async () => {
    expect(await ask('route_bunching', 'Viva Blue')).toEqual(await ask('route_bunching', 'blue'));
    expect(asked).toEqual(['blue', 'blue']);
  });

  it('an exact Live id still resolves as before, without the schedule', async () => {
    await ask('route_reliability', 'Yellow');
    await ask('route_reliability', 'yellow line');
    expect(asked).toEqual(['yellow', 'yellow']);
  });

  it('a route Live holds back still gets the held answer', async () => {
    const res = await ask('route_reliability', '99');
    expect(res).toMatchObject({ route: '99', live: null, held: true, note: 'Too few good days.' });
    expect(asked).toEqual([]);
  });

  it('a name matching no route gets the not-recorded answer, as before', async () => {
    const typed = 'Nonesuch Express';
    const res = await ask('route_reliability', typed);
    expect(asked).toEqual([]);
    expect(res).toMatchObject({ agency: agency.name, live: null });
    expect(res.note).toBe(routeIsRecorded(agency.slug, [typed]) ? MCP_ANSWER_NOTES.noLiveRoute(typed) : MCP_ANSWER_NOTES.liveRoutesOnly(agency, typed));
  });
});

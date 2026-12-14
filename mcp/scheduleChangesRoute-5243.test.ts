/**
 * CIV-5243: Strategy's planner role-play: "confirming the TTC 29 and 929 didn't change took paging through 92 rows of
 * schedule_changes". With route, schedule_changes answers for that route alone (matched as route_frequency matches): added,
 * removed, its steps before and after, or no change in this schedule. A name several routes share gives each.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = { slug: 'ttc', name: 'TTC', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const side = (midday: number) => ({ headway: { midday }, trips: 80, first: 360, last: 1380, runMinutes: [40] });
const comparison = {
  slug: 'ttc', before: { file: 'a', date: '20260901' }, after: { file: 'b', date: '20261101' }, day: 'Weekday', leftOut: [], lines: [],
  unchanged: ['29', '929', '7'],
  changes: [
    { route: '504', name: 'King', before: side(5), after: side(12), size: 'frequency' },
    { route: '41', name: 'Keele', before: side(35), after: side(40), size: 'frequency' },
    { route: '300', name: 'Bloor-Danforth', before: null, after: side(30), size: 'added' },
    { route: '7A', name: 'Bathurst', before: side(30), after: null, size: 'removed' },
    { route: '307', name: 'Bathurst', before: side(30), after: side(30), size: 'frequency' },
  ],
};
let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [agency], files: { ttc: [] }, history: [{ slug: 'ttc', routes: [] }] as never, comparisons: { ttc: comparison } as never }));
  handlers = (await import('./tools')).handlers as never;
});

describe('schedule_changes for one route (CIV-5243)', () => {
  it('TTC 29 and 929: no change in this schedule, no paging', async () => {
    for (const route of ['29', '929']) {
      const r = await handlers.schedule_changes({ agency: 'TTC', route });
      expect(r.routes).toEqual([{ route, result: MCP_ANSWER_NOTES.changesRouteUnchanged }]);
      expect(r.frequencyChanges).toBeUndefined();
      expect(r.compares).toMatch(/2026-09-01.*2026-11-01/);
    }
  });
  it('a route that moved a step gives only its own changes', async () => {
    const r = await handlers.schedule_changes({ agency: 'TTC', route: '504' });
    expect(r.routes).toHaveLength(1);
    expect(r.routes[0].result).toBe(MCP_ANSWER_NOTES.changesRouteChanged(1, 'Weekday'));
    expect(r.routes[0].frequencyChanges.every((c: { route: string }) => c.route === '504')).toBe(true);
  });
  it('a route whose figures changed without moving a step says so', async () => {
    const r = await handlers.schedule_changes({ agency: 'TTC', route: '41' });
    expect(r.routes[0].result).toBe(MCP_ANSWER_NOTES.changesRouteNoStep('Weekday'));
  });
  it('added and removed routes say so', async () => {
    expect((await handlers.schedule_changes({ agency: 'TTC', route: '300' })).routes[0].result).toBe(MCP_ANSWER_NOTES.changesRouteAdded);
    expect((await handlers.schedule_changes({ agency: 'TTC', route: '7A' })).routes[0].result).toBe(MCP_ANSWER_NOTES.changesRouteRemoved);
  });
  it('a name several routes share gives each, with its own result', async () => {
    const r = await handlers.schedule_changes({ agency: 'TTC', route: 'Bathurst' });
    expect(r.routes.map((x: { route: string }) => x.route).sort()).toEqual(['307', '7A']);
  });
  it('a route in neither schedule says so', async () => {
    const r = await handlers.schedule_changes({ agency: 'TTC', route: '999' });
    expect(r.routes).toEqual([]);
    expect(r.note).toBe(MCP_ANSWER_NOTES.changesRouteNotInComparison('999'));
  });
  it('without route, the full list is as before', async () => {
    const r = await handlers.schedule_changes({ agency: 'TTC' });
    expect(r.routes).toBeUndefined();
    expect(r.frequencyChangeCount).toBeGreaterThan(0);
  });
});

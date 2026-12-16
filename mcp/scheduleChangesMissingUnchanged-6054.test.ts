/**
 * CIV-6054 (#1872): schedule_changes for TTC 29 answered "No route named 29 is in either schedule" when the
 * comparison file had no unchanged list (files built before it was written): the 29 runs in both schedules, it
 * just didn't change. With the list missing, a route in the agency's own routes and not among the changes is
 * unchanged; a made-up route still says not found. With the list present, answers are as before.
 * The file's own lines are better evidence still: a route drawn on both sides is unchanged there even when today's
 * feed has dropped it (stale or not). Today's routes must not speak for a stale comparison, where a route launched
 * after its later schedule would otherwise read as unchanged in both compared schedules.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = { slug: 'fx', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const side = (midday: number) => ({ headway: { midday }, trips: 80, first: 360, last: 1380, runMinutes: [40] });
const routeSummary = (shortName: string, longName: string | null) => ({ key: shortName, name: shortName, shortName, longName, mode: 'Bus', routeIds: [shortName], span: null, bounds: null } as never);
const useComparison = (unchanged?: string[], opts: { lines?: unknown; today?: string[] } = {}) => {
  const base = memoryStore({
    catalog: [agency], files: { fx: [] }, history: [{ slug: 'fx', routes: [] }] as never,
    comparisons: {
      fx: {
        slug: 'fx', before: { file: 'a', date: '20260901' }, after: { file: 'b', date: '20261101' }, day: 'Weekday', leftOut: [], lines: opts.lines ?? [],
        ...(unchanged === undefined ? {} : { unchanged }),
        changes: [{ route: '504', name: 'King', before: side(5), after: side(12), size: 'frequency' }],
      },
    } as never,
  });
  data.useStore({ ...base, summaries: async () => (opts.today ?? ['29', '504']).map(short => routeSummary(short, short === '29' ? 'Queen' : 'King')) } as typeof base);
};
const bothSidesLines = { before: { '29': [[[0, 0], [1, 1]]], '504': [[[0, 0], [2, 2]]] }, after: { '29': [[[0, 0], [1, 1]]], '504': [[[0, 0], [2, 2]]] } };
const ask = (route: string) => handlers.schedule_changes({ agency: 'Fixture Transit', route }) as Promise<Record<string, any>>;

describe('schedule_changes for an unchanged route in a file with no unchanged list (CIV-6054)', () => {
  // The comparison's later schedule is 2026-11-01: 2026-11-20 is within the stale window, 2026-12-20 is past it,
  // whatever day the test runs on.
  beforeEach(() => { vi.stubEnv('ATLAS_MCP_TODAY', '2026-11-20'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('a file with the list answers as before', async () => {
    useComparison(['29']);
    const r = await ask('29');
    expect(r.routes).toEqual([{ route: '29', result: MCP_ANSWER_NOTES.changesRouteUnchanged }]);
    expect(r.note).toBeUndefined();
  });
  it('without the list, a route in the agency\'s own routes reads as not among the changes, never in neither schedule', async () => {
    useComparison(undefined);
    const r = await ask('29');
    expect(r.routes).toEqual([{ route: '29', result: MCP_ANSWER_NOTES.changesRouteUnchanged }]);
    expect(r.note).toBeUndefined();
  });
  it('without the list, a made-up route still says not found', async () => {
    useComparison(undefined);
    const r = await ask('999');
    expect(r.routes).toEqual([]);
    expect(r.note).toBe(MCP_ANSWER_NOTES.changesRouteNotInComparison('999'));
  });
  it('with the list present but the route not on it, the answer is as before', async () => {
    useComparison([]);
    const r = await ask('29');
    expect(r.routes).toEqual([]);
    expect(r.note).toBe(MCP_ANSWER_NOTES.changesRouteNotInComparison('29'));
  });
  it('drawn on both sides, a route dropped from today\'s feed still reads as unchanged', async () => {
    useComparison(undefined, { lines: bothSidesLines, today: ['504'] });
    const r = await ask('29');
    expect(r.routes).toEqual([{ route: '29', result: MCP_ANSWER_NOTES.changesRouteUnchanged }]);
    expect(r.note).toBeUndefined();
    expect(r.staleNote).toBeUndefined();
  });
  it('drawn on both sides, the stale note rides along but the route still reads as unchanged', async () => {
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-20');
    useComparison(undefined, { lines: bothSidesLines, today: ['504'] });
    const r = await ask('29');
    expect(r.routes).toEqual([{ route: '29', result: MCP_ANSWER_NOTES.changesRouteUnchanged }]);
    expect(r.staleNote).toBe(MCP_ANSWER_NOTES.staleComparison);
  });
  it('past the stale window, a route only in today\'s routes is not claimed unchanged in both schedules', async () => {
    vi.stubEnv('ATLAS_MCP_TODAY', '2026-12-20');
    useComparison(undefined);
    const r = await ask('29');
    expect(r.routes).toEqual([]);
    expect(r.note).toBe(MCP_ANSWER_NOTES.changesRouteNotInComparison('29'));
  });
});

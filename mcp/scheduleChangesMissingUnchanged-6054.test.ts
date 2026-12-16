/**
 * CIV-6054 (#1872): schedule_changes for TTC 29 answered "No route named 29 is in either schedule" when the
 * comparison file had no unchanged list (files built before it was written): the 29 runs in both schedules, it
 * just didn't change. With the list missing, a route in the agency's own routes and not among the changes is
 * unchanged; a made-up route still says not found. With the list present, answers are as before.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = { slug: 'fx', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const side = (midday: number) => ({ headway: { midday }, trips: 80, first: 360, last: 1380, runMinutes: [40] });
const routeSummary = (shortName: string, longName: string | null) => ({ key: shortName, name: shortName, shortName, longName, mode: 'Bus', routeIds: [shortName], span: null, bounds: null } as never);
const useComparison = (unchanged?: string[]) => {
  const base = memoryStore({
    catalog: [agency], files: { fx: [] }, history: [{ slug: 'fx', routes: [] }] as never,
    comparisons: {
      fx: {
        slug: 'fx', before: { file: 'a', date: '20260901' }, after: { file: 'b', date: '20261101' }, day: 'Weekday', leftOut: [], lines: [],
        ...(unchanged === undefined ? {} : { unchanged }),
        changes: [{ route: '504', name: 'King', before: side(5), after: side(12), size: 'frequency' }],
      },
    } as never,
  });
  data.useStore({ ...base, summaries: async () => [routeSummary('29', 'Queen'), routeSummary('504', 'King')] } as typeof base);
};
const ask = (route: string) => handlers.schedule_changes({ agency: 'Fixture Transit', route }) as Promise<Record<string, any>>;

describe('schedule_changes for an unchanged route in a file with no unchanged list (CIV-6054)', () => {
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
});

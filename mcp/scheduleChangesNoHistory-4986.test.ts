/**
 * CIV-4986 (Atlas-Internal #1541): schedule_changes answered for OC Transpo without saying Atlas has no History for it,
 * and three answers in the CIV-4974 round offered a year-by-year history Atlas can't give. The answer now says so.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = (slug: string, name: string) => ({ slug, name, region: 'Ontario', cities: ['Ottawa'], lastFeedExpiry: '20271231', center: [45.4, -75.7] as [number, number] });
const side = (midday: number) => ({ headway: { midday }, trips: 20, first: 360, last: 1380, runMinutes: [30] });
const comparison = (slug: string) => ({ slug, before: { file: 'a', date: '20260901' }, after: { file: 'b', date: '20261101' }, day: 'Weekday', leftOut: [], unchanged: 0, lines: [],
  changes: [{ route: '1', name: null, before: side(30), after: side(15), size: 'frequency' }] });
let handlers: Record<string, (a: Record<string, unknown>) => Promise<any>>;

beforeAll(async () => {
  const data = await import('./atlasData');
  data.useStore(memoryStore({
    catalog: [agency('octranspo', 'OC Transpo'), agency('ttc', 'TTC'), agency('sts', 'Sarnia Transit'), agency('spokane', 'Spokane Transit Authority')],
    files: { octranspo: [], ttc: [], sts: [], spokane: [] },
    history: [{ slug: 'ttc', routes: [{ routeShortName: '1', routeName: null }] }, { slug: 'spokane', routes: [{ routeShortName: '25', routeName: null }] }] as never,
    comparisons: { octranspo: comparison('octranspo'), ttc: comparison('ttc') } as never,
  }));
  handlers = (await import('./tools')).handlers as never;
});

describe('schedule_changes says when Atlas has no History for the agency (CIV-4986)', () => {
  it('carries the note for an agency History lacks', async () => {
    const r = await handlers.schedule_changes({ agency: 'OC Transpo' });
    expect(r.frequencyChangeCount).toBe(1);
    expect(r.historyNote).toBe(MCP_ANSWER_NOTES.changesNoHistory('OC Transpo'));
    expect(r.historyNote).toMatch(/no History for OC Transpo/);
  });
  it('leaves it out where History has the agency', async () => {
    expect((await handlers.schedule_changes({ agency: 'TTC' })).historyNote).toBeUndefined();
  });
  // #1567 (CIV-5094): with no comparison either, one note says Atlas has no past schedules; none calls a comparison "the only past one".
  it('says Atlas has no past schedules when it has no comparison and no History', async () => {
    const r = await handlers.schedule_changes({ agency: 'Sarnia Transit' });
    expect(r.comparison).toBeNull();
    expect(r.note).toBe(MCP_ANSWER_NOTES.changesNoPast('Sarnia Transit'));
    expect(r.historyNote).toBeUndefined();
  });
  // CIV-5965 (Spokane: 14 years of History, no comparison): the answer sends the reader to History, never "no past schedules".
  it('points to History when the agency has History but no comparison', async () => {
    const r = await handlers.schedule_changes({ agency: 'Spokane Transit Authority' });
    expect(r.comparison).toBeNull();
    expect(r.note).toBe(MCP_ANSWER_NOTES.noComparison);
    expect(r.note).toMatch(/network_history/);
    expect(r.note).toMatch(/route_history/);
  });
});

/**
 * CIV-5869: schedule_changes paging and Irregular pairs. An offset past the end read "4–3"; routesAdded and
 * routesRemoved repeated on every page with nothing saying only frequencyChanges is paged; and a route reading
 * Irregular on both sides (MBTA Midday: a wait past the slowest grade against no figure) was listed as a
 * frequency change.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const agency = { slug: 'fx', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };
const side = (midday: number | null) => ({ headway: { midday }, trips: 10, first: 360, last: 1380, runMinutes: [40] });
const useComparison = (changes: Array<Record<string, unknown>>) => data.useStore(memoryStore({
  catalog: [agency], files: { fx: [] }, history: [{ slug: 'fx', routes: [] }] as never,
  comparisons: { fx: { slug: 'fx', before: { file: 'a', date: '20260901' }, after: { file: 'b', date: '20261101' }, day: 'Weekday', leftOut: [], lines: [], unchanged: [], changes } } as never,
}));
const ask = (a: Record<string, unknown> = {}) => handlers.schedule_changes({ agency: 'Fixture Transit', ...a }) as Promise<Record<string, any>>;

describe('schedule_changes offset past the end (CIV-5869)', () => {
  const three = [
    { route: '1', name: null, before: side(10), after: side(20), size: 'frequency' },
    { route: '2', name: null, before: side(20), after: side(10), size: 'frequency' },
    { route: '3', name: null, before: side(30), after: side(15), size: 'frequency' },
  ];

  it('clamps the shown range when offset is at or past the count', async () => {
    useComparison(three);
    const first = await ask({});
    expect(first.shown).toBe('1–3');
    expect(first.frequencyChanges).toHaveLength(3);
    for (const offset of [3, 99]) {
      const r = await ask({ offset, limit: 10 });
      expect(r.frequencyChanges).toEqual([]);
      expect(r.shown).toBe('0 of 3 shown');
      expect(r.shown).not.toMatch(/4–3/);
      expect(r.frequencyChangeCount).toBe(3);
    }
  });

  it('gives no added/removed scope note when nothing was added or removed', async () => {
    useComparison(three);
    const r = await ask({});
    expect(r.routesAdded).toEqual([]);
    expect(r.routesRemoved).toEqual([]);
    expect(r.addedRemovedScopeNote).toBeUndefined();
  });
});

describe('schedule_changes added and removed are the whole comparison (CIV-5869)', () => {
  it('says so on the first page and again on a later page, where the same lists repeat', async () => {
    useComparison([
      { route: '9', name: null, before: null, after: side(15), size: 'added' },
      { route: '8', name: null, before: side(15), after: null, size: 'removed' },
      { route: '1', name: null, before: side(10), after: side(20), size: 'frequency' },
    ]);
    for (const a of [{}, { offset: 99, limit: 10 }]) {
      const r = await ask(a);
      expect(r.routesAdded).toEqual(['9']);
      expect(r.routesRemoved).toEqual(['8']);
      expect(r.addedRemovedScopeNote).toBe(MCP_ANSWER_NOTES.changesAddedRemovedWhole);
      expect(r.addedRemovedScopeNote).toMatch(/whole comparison/);
      expect(r.addedRemovedScopeNote).toMatch(/only frequencyChanges is paged/);
    }
  });
});

describe('schedule_changes Irregular to Irregular is no frequency change (CIV-5869)', () => {
  it('excludes a pair reading Irregular on both sides, either way round, and keeps a real move to or from it', async () => {
    useComparison([
      { route: '28', name: null, before: side(75), after: side(null), size: 'frequency' },
      { route: '29', name: null, before: side(null), after: side(75), size: 'frequency' },
      { route: '30', name: null, before: side(75), after: side(30), size: 'frequency' },
      { route: '31', name: null, before: side(30), after: side(75), size: 'frequency' },
    ]);
    const r = await ask({});
    expect(r.frequencyChanges.map((c: { route: string }) => c.route).sort()).toEqual(['30', '31']);
    const to30 = r.frequencyChanges.find((c: { route: string }) => c.route === '30');
    expect(to30).toMatchObject({ before: 'Irregular', after: 'every 30 min' });
    const to31 = r.frequencyChanges.find((c: { route: string }) => c.route === '31');
    expect(to31).toMatchObject({ before: 'every 30 min', after: 'Irregular' });
  });
});

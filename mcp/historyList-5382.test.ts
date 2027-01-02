/**
 * CIV-5382 (Atlas-Internal#1655, stress3 W43: every model had to decline "which agencies does Atlas have history for"):
 * list_agencies with history: true lists the agencies History has, each with its first and last year, from History's own
 * years (network_history's yearsWithHistory); query, region and country narrow it; an agency without History is not listed.
 */
import { describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { historyFiles } from './splitBuild';
import { splitPaths } from '../shared/mcpSplitStore';
import { MCP_ANSWER_NOTES } from './answerNotes';

const catalog = [
  { slug: 'alpha', name: 'Alpha Transit', region: 'Ontario', lastFeedExpiry: '20271231' },
  { slug: 'beta', name: 'Beta Bus', region: 'Ohio', lastFeedExpiry: '20271231' },
  { slug: 'gamma', name: 'Gamma Rail', region: 'Ontario', lastFeedExpiry: '20271231' },
];
const base = () => memoryStore({ catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])) as never, files: { alpha: [], beta: [], gamma: [] } as never });
type Out = { historyAgencies: number; agencies: string[]; note: string };
const ask = (args: Record<string, unknown> = {}) => handlers.list_agencies({ history: true, ...args }) as Promise<Out>;

describe('list_agencies history list (CIV-5382)', () => {
  it('lists each History agency with its first and last year, and leaves out an agency History lacks', async () => {
    data.useStore({ ...base(), historyYears: async () => ({ alpha: [2015, 2019, 2024], beta: [2021] }) });
    const out = await ask();
    expect(out.historyAgencies).toBe(2);
    expect(out.agencies).toEqual(['Alpha Transit | Ontario | 2015–2024', 'Beta Bus | Ohio | 2021']);
    expect(out.note).toBe(MCP_ANSWER_NOTES.historyList());
  });

  it('narrows by region and by name', async () => {
    data.useStore({ ...base(), historyYears: async () => ({ alpha: [2015, 2024], beta: [2021], gamma: [2018, 2020] }) });
    expect((await ask({ region: 'Ontario' })).agencies).toEqual(['Alpha Transit | Ontario | 2015–2024', 'Gamma Rail | Ontario | 2018–2020']);
    expect((await ask({ query: 'beta' })).agencies).toEqual(['Beta Bus | Ohio | 2021']);
    // CIV-5488: a narrowed list never says an agency it leaves out has no History.
    for (const args of [{ region: 'Ontario' }, { query: 'beta' }, { country: 'Canada' }]) {
      const { note } = await ask(args);
      expect(note).toBe(MCP_ANSWER_NOTES.historyList(true));
      expect(note).not.toMatch(/every agency Atlas's History has on this server|not listed has no History/);
    }
    expect((await ask({ region: ' ' })).note).toBe(MCP_ANSWER_NOTES.historyList());
  });

  it('reads each agency\'s own network where the store has no one list', async () => {
    data.useStore({ ...base(), historyIndex: async (slug: string) => (slug === 'gamma' ? [['1', null]] : null), historyNetwork: async (slug: string) => (slug === 'gamma' ? { v: 1, years: [2012, 2016], routes: [], byYear: {} } : null) } as never);
    expect((await ask()).agencies).toEqual(['Gamma Rail | Ontario | 2012–2016']);
  });

  it('the split release carries every History agency\'s years in one file', () => {
    const files = historyFiles([]);
    expect(files.find(([path]) => path === splitPaths.historyYears)?.[1]).toEqual({});
  });
});

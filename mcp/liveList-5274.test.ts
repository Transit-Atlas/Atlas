/**
 * CIV-5274 (Atlas-Internal#1633: no tool said which agencies Atlas Live records, so models probed one agency at a time):
 * list_agencies with live: true lists the agencies on the list every Live tool checks (LIVE_ARCHIVE_SLUGS), each recording
 * now or paused (RECORDING_SLUGS), with the first and last day of the recordings kept; an agency Live doesn't record is left out.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as data from './atlasData';
import { handlers } from './tools';
import { memoryStore } from '../shared/mcpMemoryStore';
import { liveReader, useLiveReader } from './liveData';
import { LIVE_ARCHIVE_SLUGS, RECORDING_SLUGS } from '../shared/liveAccess';
import { MCP_ANSWER_NOTES } from './answerNotes';

const [liveA, liveB] = LIVE_ARCHIVE_SLUGS;
const catalog = [
  { slug: liveA, name: 'Alpha Transit', region: 'Ontario', lastFeedExpiry: '20271231' },
  { slug: liveB, name: 'Beta Bus', region: 'Ohio', lastFeedExpiry: '20271231' },
  { slug: 'not-live-5274', name: 'Gamma Rail', region: 'Ontario', lastFeedExpiry: '20271231' },
];
const status = (slug: string) => (RECORDING_SLUGS.includes(slug) ? 'recording' : 'paused');
const original = liveReader();
type Out = { liveAgencies: number; agencies: string[]; note: string };
const ask = (args: Record<string, unknown> = {}) => handlers.list_agencies({ live: true, ...args }) as Promise<Out>;

describe('list_agencies Live list (CIV-5274)', () => {
  afterEach(() => useLiveReader(original));
  data.useStore(memoryStore({ catalog: catalog as never, meta: Object.fromEntries(catalog.map(a => [a.slug, { shortName: null, parentAgency: null }])) as never, files: Object.fromEntries(catalog.map(a => [a.slug, []])) as never }));

  it('lists each recorded agency with its status and the days kept, and leaves out one Live does not record', async () => {
    useLiveReader({ ...original, coverage: async (slug: string) => (slug === liveA ? { firstDay: '2026-10-01', lastDay: '2026-12-12' } : null) as never });
    const out = await ask();
    expect(out.liveAgencies).toBe(2);
    expect(out.agencies).toEqual([`Alpha Transit | Ontario | ${status(liveA)} | 2026-10-01 to 2026-12-12`, `Beta Bus | Ohio | ${status(liveB)} | no dates on this server`]);
    expect(out.note).toBe(MCP_ANSWER_NOTES.liveList());
  });

  it('narrows by region and by name', async () => {
    expect((await ask({ region: 'Ohio' })).agencies).toEqual([`Beta Bus | Ohio | ${status(liveB)} | no dates on this server`]);
    expect((await ask({ query: 'alpha' })).liveAgencies).toBe(1);
    expect((await ask({ query: 'gamma' })).liveAgencies).toBe(0);
    // CIV-5488: a narrowed list, an empty one too, never says an agency it leaves out has no recordings.
    for (const args of [{ region: 'Ohio' }, { query: 'gamma' }, { country: 'Canada' }]) {
      const { note } = await ask(args);
      expect(note).toBe(MCP_ANSWER_NOTES.liveList(true));
      expect(note).not.toMatch(/every agency Atlas Live records on this server|not listed has no Live/);
    }
  });
});

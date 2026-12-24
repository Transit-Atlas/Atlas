/**
 * CIV-7150 (Atlas-Internal#2249): the TTC's recorder keeps every route its feed sends, and the feed never sends the subway, so route_now gave
 * the whole of Line 2 as "none seen" at peak. It now says Live has no figures for the line. Never "doesn't record": a route missing from
 * Live's files can still be recorded (Hamilton 12, seen on Live the morning it had dropped out of them).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { LiveReader } from './liveData';

const agency = { slug: 'ttc', name: 'Toronto Transit Commission' };
const route = (id: string, longName: string) => ({ key: id, name: id, shortName: id, longName, mode: 'Bus', routeIds: [id] });
let readable = true;
const tooFew = [{ route: '509', reason: 'Too few good days.' }];
let held = tooFew;
const reader = {
  manifest: async (slug: string) => ({ agency: slug, thisWeek: null, lastWeek: null, routes: ['504', '29'] }),
  ranking: async () => (readable ? { held, routes: [] } : null),
  route: async () => null,
  coverage: async () => null,
} as unknown as LiveReader;

vi.mock('./atlasData', async orig => ({
  ...(await orig<typeof import('./atlasData')>()),
  publicAgencies: async () => [agency],
  findAgency: async () => agency,
  routeList: async () => [route('2', 'Bloor-Danforth Line'), route('504', 'King'), route('509', 'Harbourfront')],
}));
vi.mock('./liveData', () => ({ liveReader: () => reader }));

const { liveHandlers, routeInLiveFiles } = await import('./liveTools');
const has = (slug: string, id: string) => routeInLiveFiles(slug, { shortName: id, routeIds: [id] });

describe('a route the live feed never sends', () => {
  beforeEach(() => { readable = true; held = tooFew; });

  it('has nothing in the Live files; one with figures, or held back for too few, has', async () => {
    expect(await has('ttc', '2')).toBe(false);
    expect(await has('ttc', '504')).toBe(true);
    expect(await has('ttc', '509')).toBe(true);
  });

  it('counts as there where the files that would say are missing', async () => {
    readable = false;
    expect(await has('ttc', '2')).toBe(true);
  });

  it("an agency whose recorder names its routes is left out", async () => {
    expect(await has('mbta', 'Green-B')).toBe(true); // recorded, though Live's files neither rank it nor hold it back
  });

  it('route_reliability says it has no figures yet, never that Live doesn\'t record it', async () => {
    const res = await liveHandlers.route_reliability({ agency: agency.name, route: '2' }) as Record<string, unknown>;
    expect(res).toMatchObject({ live: null, note: MCP_ANSWER_NOTES.noLiveRoute('2') });
  });

  it('a route that drops out of Live\'s files is never called "not recorded" (Hamilton 12, held back one hour and gone the next)', async () => {
    const ask = async (tool: 'route_reliability' | 'route_bunching') => (await liveHandlers[tool]({ agency: agency.name, route: '509' }) as { note: string }).note;
    expect(await ask('route_reliability')).toBe('Too few good days.');
    held = [];
    expect(await has('ttc', '509')).toBe(false);
    for (const tool of ['route_reliability', 'route_bunching'] as const) {
      const note = await ask(tool);
      expect(note).toBe(MCP_ANSWER_NOTES.noLiveRoute('509'));
      expect(note).not.toMatch(/doesn't record/);
    }
    // route_now's "doesn't record" goes by the recorder's own route list alone, never by what the files hold.
    const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
    expect(src.match(/MCP_ANSWER_NOTES\.routeNotRecorded/g)).toHaveLength(1);
    expect(src).toMatch(/if \(!routeIsRecorded\(a\.slug, routeIds\)\) return \{[^\n]*routeNotRecorded/);
  });

  it('route_now asks only where trips run now and the half hour has no vehicle of the route; stop_now where no arrival is left', () => {
    const src = readFileSync(join(import.meta.dirname, 'liveNowTools.ts'), 'utf8');
    expect(src).toContain('if (!seen && !noTrips && !await routeInLiveFiles(');
    expect(src.indexOf('if (!sidesOut.length) {')).toBeLessThan(src.indexOf('routeInLiveFiles(a.slug, { shortName: name'));
  });
});

import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchMdb, mdbSavedAt, mdbUrl } from '../studio/mdbFeed';
import { buildLanes, passVehiclesFile, sideArg } from '../studio/studio-builds';

const config = JSON.parse(readFileSync('config/studio-builds.json', 'utf8')) as { agencies: Record<string, Record<string, { feed: Record<string, string>; date?: string; anchor?: string }> & { dryRunOnly?: boolean }> };

describe('Studio builds config (CIV-1974)', () => {
  it('names every feed by an archive zip or a MobilityDatabase dataset, with an 8-digit date', () => {
    for (const [slug, build] of Object.entries(config.agencies)) {
      for (const part of ['vehicles', 'before', 'after'] as const) {
        const { feed, date, anchor } = build[part];
        expect(Object.keys(feed), `${slug} ${part}`).toHaveLength(1);
        if (feed.archive) expect(feed.archive, `${slug} ${part}`).toMatch(/^[\w-]+-[0-9a-f]{16}$/);
        else expect(feed.mdb, `${slug} ${part}`).toMatch(/^mdb-\d+-\d{12}$/);
        if (part === 'vehicles') expect(anchor, `${slug} ${part}`).toMatch(/^\d{8}$/);
        else if (part === 'before' || date !== undefined) expect(date, `${slug} ${part}`).toMatch(/^\d{8}$/);
      }
    }
  });

  // #1871 (2026-12-20, accuracy rule): a comparison reads an ordinary week on each side, never the week that happens to be
  // running. Spokane's unpinned after side read the December 21 school-break week (66 EWU: 24 weekday trips against 46).
  // Since CIV-6050 a pinned date is read as its own week, so the 2026-12-17 refusal of a pinned 2026-11-18 no longer applies.
  it('pins a date on both sides of every comparison', () => {
    for (const [slug, b] of Object.entries(config.agencies)) {
      if (slug.startsWith('_') || !b.before) continue;
      expect(b.before.date, `${slug} before`).toMatch(/^\d{8}$/);
      expect(b.after.date, `${slug} after`).toMatch(/^\d{8}$/);
    }
  });

  it('passes a date to the comparison only when the side pins one', () => {
    expect(sideArg('/f/a.zip', { date: '20261118' })).toBe('/f/a.zip@20261118');
    expect(sideArg('/f/a.zip', {})).toBe('/f/a.zip');
  });

  it("reads a MobilityDatabase dataset from its public file", () => {
    expect(mdbUrl('mdb-2618-202606160002')).toBe('https://files.mobilitydatabase.org/mdb-2618/mdb-2618-202606160002/mdb-2618-202606160002.zip');
  });

  it('knows when MobilityDatabase saved a dataset, to sort it among our own files (CIV-7510)', () => {
    expect(new Date(mdbSavedAt('mdb-3140-202605111616')).toISOString()).toBe('2026-05-11T16:16:00.000Z');
    expect(mdbSavedAt('mdb-3140')).toBe(0);
  });

  it('asks MobilityDatabase three times before giving a file up', async () => {
    let asked = 0;
    const answers = (ok: number) => (async () => { if (++asked === 1) throw new Error('reset'); return asked === ok ? new Response('zip') : new Response('', { status: 503 }); }) as typeof fetch;
    expect((await fetchMdb('mdb-1-202605111616', { ask: answers(3), waitMs: 0 }))?.toString()).toBe('zip');
    asked = 0;
    expect(await fetchMdb('mdb-1-202605111616', { ask: answers(9), waitMs: 0 })).toBeNull();
    expect(asked).toBe(3);
  });
});

describe("Buses needed from the reprocess's own pass (CIV-3176)", () => {
  const feed = { archive: '20270102-e0355092013a310b' };
  const dir = mkdtempSync(join(tmpdir(), 'studio-pass-'));
  writeFileSync(join(dir, 'guelph-vehicles.json'), '{}');

  it("uses the pass's file when the run built one", () => {
    expect(passVehiclesFile('guelph', { vehicles: { feed, anchor: '20261121' } }, dir)).toBe(join(dir, 'guelph-vehicles.json'));
  });

  it('falls back to the archived feed when the pass built none (refused, a Studio error, a resumed run)', () => {
    expect(passVehiclesFile('kingston', { vehicles: { feed, anchor: '20261121' } }, dir)).toBeNull();
  });

  it('keeps a pinned build on its pinned feed', () => {
    expect(passVehiclesFile('guelph', { vehicles: { feed, anchor: '20261121', pinned: true } }, dir)).toBeNull();
  });
});

describe('Studio builds two at a time (CIV-7191)', () => {
  const slugs = ['guelph', 'mbta', 'ttc', 'yrt'];

  it('keeps the config order in one lane by default', () => {
    expect(buildLanes(slugs, 1)).toEqual([slugs]);
  });

  it('gives the heavy agencies their own lane, so two of them never build at once', () => {
    expect(buildLanes([...slugs, 'cta'], 2)).toEqual([['ttc', 'cta'], ['guelph', 'mbta', 'yrt']]);
    expect(buildLanes(['guelph'], 2)).toEqual([['guelph']]);
  });
});

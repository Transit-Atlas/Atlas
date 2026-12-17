import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mdbUrl, passVehiclesFile, sideArg } from '../studio/studio-builds';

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

  // Spokane, 2026-12-17: a pinned after date (Wed 2026-11-18) ran other services than the week the pipeline read
  // (2026-11-25), so its comparison stopped with exit 2. An unpublished comparison reads the pipeline's own week.
  it("never pins the after date of a comparison not yet published (dryRunOnly): it reads the pipeline's own week", () => {
    const unpublished = Object.entries(config.agencies).filter(([slug, b]) => !slug.startsWith('_') && b.dryRunOnly);
    expect(unpublished.length).toBeGreaterThan(0);
    for (const [slug, b] of unpublished) expect(b.after.date, `${slug} after`).toBeUndefined();
  });

  it('passes a date to the comparison only when the side pins one', () => {
    expect(sideArg('/f/a.zip', { date: '20261118' })).toBe('/f/a.zip@20261118');
    expect(sideArg('/f/a.zip', {})).toBe('/f/a.zip');
  });

  it("reads a MobilityDatabase dataset from its public file", () => {
    expect(mdbUrl('mdb-2618-202606160002')).toBe('https://files.mobilitydatabase.org/mdb-2618/mdb-2618-202606160002/mdb-2618-202606160002.zip');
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

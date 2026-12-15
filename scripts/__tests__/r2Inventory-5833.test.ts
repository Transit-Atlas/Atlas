/** CIV-5833: the R2 inventory's folding and report, and its weekly cloud run (read-only key, report to Atlas-Internal). */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { foldBucket, humanBytes, inventoryMarkdown, prefixOf } from '../ops/r2Inventory';

const ROOT = new URL('../..', import.meta.url).pathname;

describe('R2 inventory (CIV-5833)', () => {
  it('groups keys by prefix to the given depth', () => {
    expect(prefixOf('atlas/releases/r1/atlas.pmtiles', 2)).toBe('atlas/releases/');
    expect(prefixOf('atlas/release.json', 2)).toBe('atlas/');
    expect(prefixOf('index.json', 2)).toBe('(top level)');
  });
  it('counts and sizes each prefix, biggest first, with the bucket totals', () => {
    const inv = foldBucket('atlas', [
      { key: 'atlas/releases/r1/a.pmtiles', size: 3000, lastModified: '2026-12-01T00:00:00Z' },
      { key: 'atlas/releases/r2/a.pmtiles', size: 4000, lastModified: '2026-12-08T00:00:00Z' },
      { key: 'atlas/release.json', size: 10 },
    ]);
    expect(inv).toMatchObject({ objects: 3, bytes: 7010 });
    expect(inv.prefixes[0]).toEqual({ prefix: 'atlas/releases/', objects: 2, bytes: 7000, newest: '2026-12-08T00:00:00Z' });
  });
  it('writes sizes in readable units and marks a refused bucket', () => {
    expect(humanBytes(512)).toBe('512 B');
    expect(humanBytes(1536)).toBe('1.5 KB');
    const md = inventoryMarkdown([foldBucket('atlas', [{ key: 'a/b', size: 2048 }]), { bucket: 'atlas-live', objects: 0, bytes: 0, prefixes: [], error: 'refused (AccessDenied)' }], '2026-12-15T00:00:00Z');
    expect(md).toContain('| atlas | 1 | 2.0 KB |');
    expect(md).toContain('| atlas-live | not listed | refused (AccessDenied) |');
    expect(md).toContain('## atlas');
    expect(md).not.toContain('## atlas-live');
  });
  it('runs weekly with the read-only inventory key, never the write pair, and commits to Atlas-Internal', () => {
    const text = readFileSync(join(ROOT, '.github/workflows/r2-inventory-weekly.yml'), 'utf8');
    const wf = load(text) as { on: { schedule: { cron: string }[] }; jobs: { inventory: { env: Record<string, string> } } };
    expect(wf.on.schedule.length).toBe(1);
    expect(wf.jobs.inventory.env.R2_INVENTORY_ACCESS_KEY_ID).toBe('${{ secrets.R2_INVENTORY_ACCESS_KEY_ID }}');
    expect(text).not.toMatch(/secrets\.R2_(ACCESS_KEY_ID|SECRET_ACCESS_KEY)\b/);
    expect(text).toContain('docs/operations/R2_INVENTORY.md');
  });
});

// CIV-6037: a History re-read is compared with the live map, and can't be written without that.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareWithMap, mapCheckRefusal } from '../history-map-check.js';
import { runUpload } from '../history-v2-upload.js';

const route = (h: number, p = { amPeak: h, midday: 20 }) => ({ rep: { h, p } }) as never;

describe('History against the live map (CIV-6037)', () => {
  it('passes when every shared route reads the same, whatever the key order', () => {
    const r = compareWithMap('x', { A: route(10), R: route(5) }, { A: { rep: { p: { midday: 20, amPeak: 10 }, h: 10 } } as never });
    expect(r).toMatchObject({ ok: true, compared: 1, same: 1, differ: [] });
  });

  it('fails on one route read by its slowest branch, unless that many were allowed', () => {
    const map = { A: route(16), B: route(10) };
    const job = { A: route(30), B: route(10) };
    expect(compareWithMap('x', map, job)).toMatchObject({ ok: false, same: 1, differ: [{ route: 'A' }] });
    expect(compareWithMap('x', map, job, 1).ok).toBe(true);
  });

  it('fails when there is nothing to compare', () => {
    expect(compareWithMap('x', { A: route(16) }, {}, 5)).toMatchObject({ ok: false, reason: 'no route to compare' });
  });

  it('the upload of a re-read refuses without a passing report for that agency', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'map-check-'));
    try {
      const path = join(dir, 'r.json');
      expect(mapCheckRefusal('stm', undefined)).toContain('--map-check');
      expect(mapCheckRefusal('stm', path)).toContain('could not read');
      writeFileSync(path, JSON.stringify({ slug: 'ttc', ok: true, compared: 5 }));
      expect(mapCheckRefusal('stm', path)).toContain('for ttc');
      writeFileSync(path, JSON.stringify({ slug: 'stm', ok: false, compared: 5, reason: '2 route(s) read differently from the live map' }));
      expect(mapCheckRefusal('stm', path)).toContain('2 route(s)');
      writeFileSync(path, JSON.stringify({ slug: 'stm', ok: true, compared: 5 }));
      expect(mapCheckRefusal('stm', path)).toBeNull();
      await expect(runUpload({ argv: ['--slug', 'stm', '--dir', dir, '--replace-approved', 'CIV-4374', '--write'], env: { ATLAS_HISTORY_V2: '1' } })).rejects.toThrow('--map-check');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('the workflow runs the check in both modes, and before the write', () => {
    const yml = readFileSync('.github/workflows/history-rebuild.yml', 'utf8');
    const [dry, write] = yml.split('\n  write:\n');
    for (const job of [dry, write]) expect(job).toContain('npx tsx pipeline/history-map-check.ts --slug "$s"');
    expect(write.indexOf('history-map-check.ts')).toBeLessThan(write.indexOf('pipeline/history-v2-upload.ts'));
  });
});

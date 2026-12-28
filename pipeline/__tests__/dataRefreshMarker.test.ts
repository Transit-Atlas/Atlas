import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { keepCount } from '../../scripts/ops/agency-id-issues';
import { generateAgencyIndex } from '../../scripts/agencyIndexGeneration';
import { canRebuildPmtilesAfterRefresh, dataRefreshGuardError, hashIndex, type DataRefreshMarker, writeRefreshRunResult } from '../dataRefreshMarker';

// Never write the real tmp/atlas-refresh-result.json: a running refresh reads it to decide
// whether PMTiles may be rebuilt.
const resultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-refresh-result-'));
const resultPath = path.join(resultDir, 'atlas-refresh-result.json');
afterAll(() => fs.rmSync(resultDir, { recursive: true, force: true }));

describe('data refresh marker guard', () => {
  it('rejects PMTiles builds without a successful refresh', () => {
    expect(dataRefreshGuardError(null, __filename)).toContain('No successful data refresh');
  });

  it('rejects a marker when the agency index changed afterward', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-marker-'));
    const indexPath = path.join(dir, 'index.json');
    fs.writeFileSync(indexPath, '{"agencies":[]}');
    const marker: DataRefreshMarker = {
      generatedAt: new Date().toISOString(),
      source: 'refresh',
      slugs: ['example'],
      indexSha256: hashIndex(indexPath),
      complete: true,
    };
    fs.writeFileSync(indexPath, '{"agencies":[{"slug":"changed"}]}');
    expect(dataRefreshGuardError(marker, indexPath)).toContain('agency index changed');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('the list as the refresh workflow leaves it (CIV-7769)', () => {
    /** The refresh stamps the list; `change` edits the configs; the list is made again and checked. */
    const after = (change: (dir: string, edit: (fields: object) => void) => void) => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-list-')), dir = path.join(root, 'agencies'), indexPath = path.join(root, 'index.json');
      const file = path.join(dir, 'barrie.json');
      fs.mkdirSync(dir);
      for (const name of ['order.json', 'barrie.json']) fs.writeFileSync(path.join(dir, name), name === 'order.json' ? '["barrie"]' : fs.readFileSync('config/agencies/barrie.json'));
      const makeList = () => fs.writeFileSync(indexPath, generateAgencyIndex(dir).contents);
      const edit = (fields: object) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...fields }));
      edit({ cities: undefined });
      makeList();
      const marker: DataRefreshMarker = { generatedAt: '', source: 'refresh', slugs: ['barrie'], indexSha256: hashIndex(indexPath), complete: true };
      change(dir, edit);
      makeList();
      const error = dataRefreshGuardError(marker, indexPath);
      fs.rmSync(root, { recursive: true, force: true });
      return error;
    };

    it('is taken after an agency id is reported', () => {
      expect(after(dir => keepCount({ slug: 'barrie', id: '124', routes: 3 } as never, dir))).toBeNull();
    });
    it('is taken after a missing city list is filled', () => {
      expect(after((_dir, edit) => edit({ cities: ['Barrie, Ontario'] }))).toBeNull();
    });
    it('is refused after any other change', () => {
      expect(after((_dir, edit) => edit({ lastFeedContentKey: 'another feed' }))).toContain('agency index changed');
      expect(after((_dir, edit) => edit({ excludeRouteShortNames: ['8'] }))).toContain('agency index changed');
    });
  });

  it('marks a batch incomplete when one requested agency is stale', () => {
    const result = writeRefreshRunResult(['good', 'bad'], { good: 'processed', bad: 'stale' }, resultPath);
    expect(result.complete).toBe(false);
  });

  it('lets a full run rebuild PMTiles when agencies kept their live data, but not when one failed', () => {
    const kept = writeRefreshRunResult(['a', 'b', 'c', 'd'], { a: 'processed', b: 'stale', c: 'skipped', d: 'refused' }, resultPath);
    expect(kept.complete).toBe(false);
    expect(canRebuildPmtilesAfterRefresh(kept)).toBe(true);
    const failed = writeRefreshRunResult(['a', 'b'], { a: 'processed', b: 'failed' }, resultPath);
    expect(canRebuildPmtilesAfterRefresh(failed)).toBe(false);
    expect(JSON.parse(fs.readFileSync(resultPath, 'utf8'))).toMatchObject({ statuses: { b: 'failed' }, complete: false });
  });
});

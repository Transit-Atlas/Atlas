import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// CIV-4717: the agency pages build read public/data/catalog-beta.json and failed where build:agency-data hadn't run.
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('agency pages build: beta catalog (CIV-4717)', () => {
  it('builds the catalog from config/agencies when public/data has none', async () => {
    const root = mkdtempSync(join(tmpdir(), 'civ4717-'));
    dirs.push(root);
    symlinkSync(resolve(import.meta.dirname, '../../config'), join(root, 'config'));
    expect(existsSync(join(root, 'public/data/catalog-beta.json'))).toBe(false);
    const { readBetaCatalog } = await import('../build/build-agency-page-summaries');
    const catalog = readBetaCatalog(root);
    expect(existsSync(join(root, 'public/data/catalog-beta.json'))).toBe(true);
    expect(catalog.agencies.length).toBeGreaterThan(100);
  });
});

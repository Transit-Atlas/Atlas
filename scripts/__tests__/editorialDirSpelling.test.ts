import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editorialDir } from '../editorialDrafts';

// CIV-5767 follow-up: the dev server's watcher reports each file's on-disk spelling, so the drafts folder must be given that
// way too, or an edit never reaches the page (5182 served stale drafts while the default said "Atlas-Editorial").
describe('editorialDir gives the folder as it is spelled on disk', () => {
  it('fixes the case of a folder named with other capitals', () => {
    const root = mkdtempSync(join(tmpdir(), 'atlas-ed-'));
    mkdirSync(join(root, 'Atlas-editorial'));
    const dir = editorialDir({ ATLAS_EDITORIAL_DIR: join(root, 'Atlas-Editorial') } as NodeJS.ProcessEnv);
    // A case-sensitive disk has no such folder and keeps the path as given; this Mac's disk returns the real spelling.
    expect(dir.endsWith(process.platform === 'darwin' ? '/Atlas-editorial' : '/Atlas-Editorial')).toBe(true);
    expect(editorialDir({ ATLAS_EDITORIAL_DIR: join(root, 'Atlas-editorial') } as NodeJS.ProcessEnv).endsWith('/Atlas-editorial')).toBe(true);
  });
  it('keeps a missing folder as given', () => {
    expect(editorialDir({ ATLAS_EDITORIAL_DIR: '/nowhere/Atlas-Editorial' } as NodeJS.ProcessEnv)).toBe('/nowhere/Atlas-Editorial');
  });
});

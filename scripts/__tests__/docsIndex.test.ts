import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { atlasInternalForTests, atlasInternalPath } from '../lib/atlasInternal';
// @ts-expect-error: a plain-node .mjs script with no type file.
import { brokenIndexLinks, docsMarkdownFiles, missingIndexRows } from '../lib/docsIndex.mjs';

// One index, one row per doc. CIV-4572: most docs moved to the private Atlas-Internal repo, whose docs/README.md indexes
// them; this repo's docs/README.md indexes what stays public (the root files, the legal pages, the generated and
// test-checked docs). A new doc without a row in its own repo's index fails this test. CIV-6134: the check itself
// lives once in scripts/lib/docsIndex.mjs, which Atlas-Internal's own workflow also runs on each of its pushes, so a
// missing row there fails there first. This test stays as Atlas's own gate for both indexes.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('docs index (docs/README.md)', () => {
  it('has a row for every root markdown file and every markdown file under docs/', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.md'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const scoped = files.filter(f => !f.includes('/') || f.startsWith('docs/'));
    const missing = missingIndexRows(root, scoped);
    expect(missing, `Add a row to docs/README.md for: ${missing.join(', ')}`).toEqual([]);
  });

  it('links only to files that exist', () => {
    const broken = brokenIndexLinks(root);
    expect(broken, `Broken links in docs/README.md: ${broken.join(', ')}`).toEqual([]);
  });
});

describe.runIf(atlasInternalForTests('the Atlas-Internal docs index'))('Atlas-Internal docs index (its docs/README.md)', () => {
  const internal = atlasInternalPath();

  it('has a row for every markdown file under its docs/', () => {
    const missing = missingIndexRows(internal, docsMarkdownFiles(internal));
    expect(missing, `Add a row to Atlas-Internal's docs/README.md for: ${missing.join(', ')}`).toEqual([]);
  });

  it('links only to files that exist', () => {
    const broken = brokenIndexLinks(internal);
    expect(broken, `Broken links in Atlas-Internal's docs/README.md: ${broken.join(', ')}`).toEqual([]);
  });
});

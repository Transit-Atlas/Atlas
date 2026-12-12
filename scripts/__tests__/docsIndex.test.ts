import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { atlasInternalForTests, atlasInternalPath } from '../lib/atlasInternal';

// One index, one row per doc. CIV-4572: most docs moved to the private Atlas-Internal repo, whose docs/README.md indexes
// them; this repo's docs/README.md indexes what stays public (the root files, the legal pages, the generated and
// test-checked docs). A new doc without a row in its own repo's index fails this test.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Relative link targets in an index, resolved from its repo root, fragments removed. */
function indexLinks(repoRoot: string): string[] {
  const indexPath = path.join(repoRoot, 'docs', 'README.md');
  const targets: string[] = [];
  for (const match of readFileSync(indexPath, 'utf8').matchAll(/\]\(([^)\s]+)\)/g)) {
    const raw = match[1];
    if (/^[a-z]+:/i.test(raw) || raw.startsWith('#')) continue;
    const file = raw.split('#')[0];
    if (!file) continue;
    targets.push(path.relative(repoRoot, path.resolve(path.dirname(indexPath), file)));
  }
  return targets;
}

/** The decision files are indexed by DECISIONS.md and decisions/README.md (decisionsSplit.test.ts checks those links). */
const decisionFile = (file: string) => file.startsWith('docs/product/decisions/') && file !== 'docs/product/decisions/README.md';

describe('docs index (docs/README.md)', () => {
  it('has a row for every root markdown file and every markdown file under docs/', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.md'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
    const linked = new Set(indexLinks(root));
    const missing = files.filter(f => f !== 'docs/README.md' && !decisionFile(f) && (!f.includes('/') || f.startsWith('docs/')) && !linked.has(f));
    expect(missing, `Add a row to docs/README.md for: ${missing.join(', ')}`).toEqual([]);
  });

  it('links only to files that exist', () => {
    const broken = indexLinks(root).filter(target => !existsSync(path.join(root, target)));
    expect(broken, `Broken links in docs/README.md: ${broken.join(', ')}`).toEqual([]);
  });
});

describe.runIf(atlasInternalForTests('the Atlas-Internal docs index'))('Atlas-Internal docs index (its docs/README.md)', () => {
  const internal = atlasInternalPath();
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : name.endsWith('.md') ? [path.relative(internal, p)] : [];
  });

  it('has a row for every markdown file under its docs/', () => {
    const linked = new Set(indexLinks(internal));
    const missing = walk(path.join(internal, 'docs')).filter(f => f !== 'docs/README.md' && !decisionFile(f) && !linked.has(f));
    expect(missing, `Add a row to Atlas-Internal's docs/README.md for: ${missing.join(', ')}`).toEqual([]);
  });

  it('links only to files that exist', () => {
    const broken = indexLinks(internal).filter(target => !existsSync(path.join(internal, target)));
    expect(broken, `Broken links in Atlas-Internal's docs/README.md: ${broken.join(', ')}`).toEqual([]);
  });
});

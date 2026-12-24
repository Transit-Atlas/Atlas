// CIV-6134 (tmp-known/fixes.md item 6): the docs-index check lives once in scripts/lib/docsIndex.mjs, run by
// scripts/__tests__/docsIndex.test.ts here and by Atlas-Internal's own docs-index workflow there (the template at
// scripts/ci/atlasInternalDocsIndexWorkflow.yml, copied into that repo as .github/workflows/docs-index.yml). These
// fixture tests pin that shared check: a doc with no row is named, a decision file needs no row, a broken index
// link is named, the CLI exits 1 then 0, and the template still runs the shared script on each push.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error: a plain-node .mjs script with no type file.
import { docsIndexProblems } from '../lib/docsIndex.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'lib', 'docsIndex.mjs');
const TEMPLATE = path.join(ROOT, 'scripts', 'ci', 'atlasInternalDocsIndexWorkflow.yml');

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A tiny repo: docs/README.md linking `linked` (plus `extraIndex` rows), with the given doc files present. */
function fixture(linked: string[], docs: string[], extraIndex = ''): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-index-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'docs'), { recursive: true });
  writeFileSync(path.join(dir, 'docs', 'README.md'), ['# Docs', '', ...linked.map(f => `- [${f}](${f})`), extraIndex].join('\n'));
  for (const f of docs) {
    const p = path.join(dir, f);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, '# Doc\n');
  }
  return dir;
}

describe('shared docs-index check (CIV-6134)', () => {
  it('names a doc with no row and a broken link, and asks no row for a decision file', () => {
    const dir = fixture(
      ['a.md', 'gone.md'],
      ['docs/a.md', 'docs/b.md', 'docs/product/decisions/2026-01.md'],
    );
    expect(docsIndexProblems(dir)).toEqual([
      'Add a row to docs/README.md for: docs/b.md',
      'Broken link in docs/README.md: docs/gone.md',
    ]);
  });

  it('the CLI exits 1 naming the missing row, then exits 0 once the row is added', () => {
    const dir = fixture(['a.md'], ['docs/a.md', 'docs/b.md']);
    const bad = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('Add a row to docs/README.md for: docs/b.md');

    writeFileSync(path.join(dir, 'docs', 'README.md'), '# Docs\n\n- [a](a.md)\n- [b](b.md)\n');
    const good = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('every doc under docs/ has a row');
  });

  it('the Atlas-Internal workflow template runs the shared script on each push, with no secrets', () => {
    const text = readFileSync(TEMPLATE, 'utf8');
    const wf = load(text) as { jobs?: Record<string, { steps?: { uses?: string; run?: string; env?: Record<string, unknown>; with?: Record<string, unknown> }[] }>; permissions?: Record<string, string> };
    expect(wf.permissions).toEqual({ contents: 'read' });
    expect(text).toMatch(/^ {2}push:/m);
    const steps = wf.jobs?.['docs-index']?.steps ?? [];
    expect(steps.some(s => s.with?.repository === 'Transit-Atlas/Atlas')).toBe(true);
    const run = steps.map(s => s.run ?? '').join('\n');
    expect(run).toContain('scripts/lib/docsIndex.mjs');
    expect(run).not.toMatch(/secrets\./);
    // The logic stays in the one shared file; the template must not carry its own copy of the parsing.
    expect(text).not.toMatch(/matchAll/);
  });
});

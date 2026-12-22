/**
 * CIV-5856 (security audit, 2026-12-14): every third-party action a workflow or local action uses is pinned to a full
 * commit SHA, with its tag as a trailing comment (`uses: actions/checkout@<40 hex> # v4`). A tag can be moved to other
 * code by whoever controls the action's repo; a commit can't. Dependabot (github-actions, .github/dependabot.yml) bumps
 * the SHA and the comment together. Local actions (`uses: ./...`) are part of this repo and need no pin.
 * Shrink-only at zero: no unpinned line is allowed.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const yamlFiles = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const p = join(dir, name);
  return statSync(p).isDirectory() ? yamlFiles(p) : /\.ya?ml$/.test(name) ? [p] : [];
});

const usesLines = () => yamlFiles('.github').flatMap(file => readFileSync(file, 'utf8').split('\n')
  .map((line, i) => ({ where: `${file}:${i + 1}`, line }))
  .filter(({ line }) => /^\s*(?:-\s+)?uses:\s*\S/.test(line)));

describe('third-party actions are pinned to a commit (CIV-5856)', () => {
  it('finds the uses: lines it checks', () => {
    expect(usesLines().length).toBeGreaterThan(100);
  });

  it('pins every non-local uses: to a 40-character SHA with its tag as a comment', () => {
    const unpinned = usesLines()
      .filter(({ line }) => !/uses:\s*['"]?\.\//.test(line))
      .filter(({ line }) => !/uses:\s*[\w.-]+\/[\w./-]+@[0-9a-f]{40}\s+#\s*\S+\s*$/.test(line))
      .map(({ where, line }) => `${where}: ${line.trim()}`);
    expect(unpinned, 'pin to the commit: uses: owner/repo@<sha> # <tag> (gh api repos/<owner>/<repo>/commits/<tag> -q .sha)').toEqual([]);
  });
});

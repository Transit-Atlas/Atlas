/** CIV-5315: .githooks/commit-msg refuses any Co-authored-by line (the Cursor CLI added one on its first job). */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOK = resolve(import.meta.dirname, '../../.githooks/commit-msg');
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

/** Runs the hook on a message in an empty git repo (nothing staged, so only the message rules apply). */
function hookPasses(message: string): boolean {
  const dir = mkdtempSync(join(tmpdir(), 'coauthor-hook-'));
  dirs.push(dir);
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const msg = join(dir, 'MSG');
  writeFileSync(msg, message);
  return spawnSync('sh', [HOOK, msg], { cwd: dir, encoding: 'utf8' }).status === 0;
}

describe('commit-msg: no co-author lines (CIV-5315)', () => {
  it('refuses a Co-authored-by line in any case or indent', () => {
    expect(hookPasses('CIV-1: a fix\n\nBody.\n\nCo-authored-by: Grok Build <cursoragent@cursor.com>\n')).toBe(false);
    expect(hookPasses('CIV-1: a fix\n\nco-authored-by: Someone <a@b.c>\n')).toBe(false);
    expect(hookPasses('CIV-1: a fix\n\n  Co-Authored-By: Claude <noreply@anthropic.com>\n')).toBe(false);
  });
  it('lets a message through that only mentions co-authors in its text', () => {
    expect(hookPasses('CIV-1: a fix\n\nThe hook now refuses a Co-authored-by line.\n')).toBe(true);
  });
});

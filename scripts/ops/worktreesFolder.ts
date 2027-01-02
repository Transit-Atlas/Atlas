import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

/** Atlas-worktrees, next to the main checkout, from any worktree. */
export function worktreesFolder(): string {
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
  return join(dirname(dirname(resolve(gitDir))), 'Atlas-worktrees');
}

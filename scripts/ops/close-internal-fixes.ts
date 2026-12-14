/**
 * CIV-5321: the backstop that closes Atlas-Internal issues a pushed main commit says it fixes, for when GitHub didn't
 * (a bare "Fixes #N", which GitHub reads as the public repo's #N, or a cross-repo close it skipped). Each issue gets a
 * comment naming the commit, so a wrong close is easy to see and reopen.
 *
 *   npx tsx scripts/ops/close-internal-fixes.ts <before>..<after>   the commits of one push (the workflow)
 *   npx tsx scripts/ops/close-internal-fixes.ts --since 2026-12-08  every main commit since issues moved (the sweep)
 *   add --dry-run to list what it would close without closing.
 *
 * A bare #N counts only when the public repo has no open issue #N, so a fix for a visitor's public report is left to
 * GitHub. Needs gh signed in with write access to Atlas-Internal (GH_TOKEN in CI).
 */
import { execFileSync } from 'node:child_process';
import { CODE_REPO } from '../../shared/codeRepo';
import { fixRefs, INTERNAL_REPO } from './internalFixRefs';

const PUBLIC_REPO = CODE_REPO;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const since = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
const range = args.find(a => a.includes('..'));
if (!since && !range) throw new Error('Give a commit range (before..after) or --since YYYY-MM-DD.');

const gh = (...a: string[]) => execFileSync('gh', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const state = (repo: string, n: number): string | null => {
  try { return gh('api', `repos/${repo}/issues/${n}`, '-q', 'if .pull_request then "pr" elif (.html_url | contains("/' + repo + '/")) then .state else "moved" end'); }
  catch { return null; }
};

const log = execFileSync('git', ['log', '--format=%H%x1f%B%x1e', ...(since ? [`--since=${since}`, 'HEAD'] : [range!])], { encoding: 'utf8' });
const wanted = new Map<number, string>();
for (const entry of log.split('\x1e')) {
  const [sha, body] = entry.trim().split('\x1f');
  if (!sha || !body) continue;
  const { full, bare } = fixRefs(body);
  for (const n of full) if (!wanted.has(n)) wanted.set(n, sha);
  for (const n of bare) if (!wanted.has(n) && state(PUBLIC_REPO, n) !== 'open') wanted.set(n, sha);
}

let closed = 0;
for (const [n, sha] of [...wanted].sort((a, b) => a[0] - b[0])) {
  if (state(INTERNAL_REPO, n) !== 'open') continue;
  const short = sha.slice(0, 9);
  const subject = execFileSync('git', ['log', '-1', '--format=%s', sha], { encoding: 'utf8' }).trim();
  console.log(`${dryRun ? 'would close' : 'closing'} ${INTERNAL_REPO}#${n}: fixed by ${short} (${subject})`);
  if (!dryRun) {
    gh('issue', 'close', String(n), '-R', INTERNAL_REPO, '-c', `Fixed by ${PUBLIC_REPO}@${sha} (${subject}). Closed by the push backstop (CIV-5321): reopen if this commit didn't fix it.`);
  }
  closed++;
}
console.log(`${dryRun ? 'Would close' : 'Closed'} ${closed} Atlas-Internal issue(s).`);

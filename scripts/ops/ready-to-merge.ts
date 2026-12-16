/**
 * CIV-5840: `npm run -s ready-to-merge` from the main checkout (or any worktree; branches are shared). Lists every local
 * branch not yet in main with its as-merge verdict, and writes the ready ones as a merge-ready.sh batch file:
 *
 *   npm run -s ready-to-merge [-- --out <file>]      then   scripts/ops/merge-ready.sh --batch <file> --cloud
 *
 * Default file: ~/.cache/atlas-merge/ready.batch, rewritten on every run (nothing kept by hand). Verdicts come from the
 * merge-check-tag.yml runs (their result files are cached in ~/.cache/atlas-merge/results); Linear statuses from the
 * read-only key in the keychain (find-rule's, service atlas-find-rule-linear), never printed. Without the key the board
 * still lists the PASSes, marked "Linear not read". Reads only: it moves no branch and pushes nothing.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { keychainKey } from './findRuleLinear';
import { type AsMergeRun, type RowInput, type TrialMerge, type Verdict, batchLines, boardLines, buildRow, parseTrialMerge, runVerdict } from './readyToMerge';

const REPO = 'Transit-Atlas/Atlas';
const CACHE = join(homedir(), '.cache', 'atlas-merge');
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const out = oi >= 0 && args[oi + 1] ? args[oi + 1] : join(CACHE, 'ready.batch');

const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const gitOr = (fallback: string, ...a: string[]) => { try { return git(...a); } catch { return fallback; } };

const localMain = git('rev-parse', 'main');
const branches = git('for-each-ref', '--no-merged', 'main', '--format=%(refname:short) %(objectname)', 'refs/heads')
  .split('\n').filter(Boolean).map(l => { const [branch, tip] = l.split(' '); return { branch, tip }; })
  .filter(b => b.branch !== 'main');

// The as-merge runs, newest first; each one's trial-merge commit names the tip it checked.
interface GhRun { databaseId: number; url: string; headSha: string; conclusion: string; createdAt: string; headBranch: string }
const runs = (JSON.parse(execFileSync('gh', ['run', 'list', '-R', REPO, '--workflow', 'merge-check-tag.yml', '-L', '300',
  '--json', 'databaseId,url,headSha,conclusion,createdAt,headBranch'], { encoding: 'utf8' })) as GhRun[])
  .filter(r => r.headBranch.includes('-asmerge-'));
const byTip = new Map<string, { run: AsMergeRun; trial: TrialMerge }>();
const tips = new Set(branches.map(b => b.tip));
for (const r of runs) {
  const trial = parseTrialMerge(gitOr('', 'log', '-1', '--format=%P%n%s', r.headSha));
  if (!trial || !tips.has(trial.tip) || byTip.has(trial.tip)) continue;
  byTip.set(trial.tip, { run: { id: r.databaseId, url: r.url, headSha: r.headSha, conclusion: r.conclusion, createdAt: r.createdAt }, trial });
}

/** A finished run's result file, cached (a run's result never changes). */
function resultText(run: AsMergeRun): string | null {
  const dir = join(CACHE, 'results'), file = join(dir, `${run.id}.txt`);
  if (existsSync(file)) return readFileSync(file, 'utf8');
  const tmp = mkdtempSync(join(tmpdir(), 'ready-'));
  try {
    execFileSync('gh', ['run', 'download', String(run.id), '-R', REPO, '-n', 'merge-check-result', '-D', tmp], { stdio: 'ignore' });
    const text = readFileSync(join(tmp, 'result.txt'), 'utf8');
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text);
    return text;
  } catch { return null; } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// Linear: each CIV-ID's status and whether an open item blocks it.
async function linearStatuses(ids: string[]): Promise<Map<string, { status: string; blocked: boolean }> | null> {
  const key = keychainKey();
  if (!key || !ids.length) return null;
  const fields = ids.map((id, i) => `i${i}: issue(id: "${id}") { identifier state { name } inverseRelations { nodes { type issue { state { type } } } } }`).join('\n');
  try {
    const res = await fetch('https://api.linear.app/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: `query { ${fields} }` }) });
    const json = await res.json() as { data?: Record<string, { identifier: string; state: { name: string }; inverseRelations: { nodes: { type: string; issue: { state: { type: string } } }[] } } | null> };
    const map = new Map<string, { status: string; blocked: boolean }>();
    for (const v of Object.values(json.data ?? {})) {
      if (!v) continue;
      const blocked = v.inverseRelations.nodes.some(n => n.type === 'blocks' && !['completed', 'canceled'].includes(n.issue.state.type));
      map.set(v.identifier, { status: v.state.name, blocked });
    }
    return map;
  } catch { return null; }
}

const inputs: RowInput[] = branches.map(b => {
  const subjects = gitOr('', 'log', '--reverse', '--no-merges', '--format=%s', `main..${b.tip}`).split('\n').filter(Boolean);
  const found = byTip.get(b.tip);
  let check: RowInput['check'];
  if (found) {
    const verdict: Verdict = runVerdict(found.run, found.run.conclusion === 'success' ? resultText(found.run) : null);
    check = { ...found, verdict };
  }
  return { branch: b.branch, tip: b.tip, subjectsOldestFirst: subjects, localMain, check };
});
let rows = inputs.map(buildRow);
const passIds = [...new Set(rows.filter(r => r.verdict === 'pass' && r.civ).map(r => r.civ))];
const linear = await linearStatuses(passIds);
rows = inputs.map((i, n) => {
  const l = linear?.get(rows[n].civ);
  return buildRow({ ...i, status: l?.status, blocked: l?.blocked });
});
// Only branches with a check are on the board; the rest are listed as a count.
const checked = rows.filter(r => r.verdict !== 'none');
const lines = batchLines(rows);
mkdirSync(join(out, '..'), { recursive: true });
writeFileSync(out, [`# ready-to-merge (CIV-5840), written ${new Date().toISOString()} on main ${localMain.slice(0, 9)}`, ...lines, ''].join('\n'));

for (const l of boardLines(checked)) console.log(l);
const unchecked = rows.length - checked.length;
if (unchecked) console.log(`\n${unchecked} other local branch${unchecked === 1 ? '' : 'es'} not in main have no as-merge check of their tip.`);
if (!linear && passIds.length) console.log('Linear not read (no key in the keychain): Waiting on Ryan and blocked items are not held back.');
console.log(`\n${lines.length} ready, written to ${out}\nMerge them: scripts/ops/merge-ready.sh --batch ${out} --cloud`);

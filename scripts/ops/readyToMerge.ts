/**
 * CIV-5840 (Ryan, 2026-12-14, picked "Yes to 2": a ready-to-merge board): the branches waiting to merge, read from the
 * as-merge checks themselves, so the manager no longer keeps them by hand in /tmp batch files.
 *
 * A worker's `run-checks.sh --cloud --as-merge <CIV-ID>` (worker-merge-check.sh) makes a local trial-merge commit
 * ("As-merge check of <branch> (<CIV-ID>)", parents: main then the branch tip) and pushes a check/ tag at it; the
 * merge-check-tag.yml run's head SHA is that commit. So for each recent run the commit gives the main it was checked
 * on and the tip it checked, and the run gives the verdict (its merge-check-result file, "pass" or "fail ...").
 *
 * A branch is ready when its current tip has a PASS and its Linear item isn't Waiting on Ryan or blocked. A PASS on
 * an older main than local main is still listed, flagged "older main", since main has moved since (a merge round).
 * Pure helpers here; the git, gh and Linear calls are in ready-to-merge.ts.
 */

export interface AsMergeRun {
  /** merge-check-tag.yml run id and link. */
  id: number;
  url: string;
  /** The trial-merge commit the check/ tag pointed at. */
  headSha: string;
  conclusion: string;
  createdAt: string;
}

/** What a trial-merge commit says: the main it was made on, the tip it merged, and the branch and CIV-ID it names. */
export interface TrialMerge { main: string; tip: string; branch: string; civ: string }

export type Verdict = 'pass' | 'fail' | 'running' | 'none';

export interface BranchRow {
  branch: string;
  tip: string;
  civ: string;
  summary: string;
  verdict: Verdict;
  run?: AsMergeRun;
  /** The main the PASS (or FAIL) was checked on. */
  checkedMain?: string;
  /** The PASS was on an older main than local main. */
  olderMain: boolean;
  /** Linear status, when known. */
  status?: string;
  blocked: boolean;
  ready: boolean;
  note: string;
}

const TRIAL_SUBJECT = /^As-merge check of (\S+) \((CIV-\d+)\)/;

/** Parses `git log -1 --format='%P%n%s' <sha>` of a trial-merge commit, or null for anything else. */
export function parseTrialMerge(logOutput: string): TrialMerge | null {
  const [parents = '', subject = ''] = logOutput.trim().split('\n');
  const [main, tip, ...rest] = parents.trim().split(/\s+/);
  const m = subject.match(TRIAL_SUBJECT);
  if (!main || !tip || rest.length || !m) return null;
  return { main, tip, branch: m[1], civ: m[2] };
}

/** The run's verdict: a finished run reads its result file's first word; an unfinished one is running. */
export function runVerdict(run: AsMergeRun, resultText: string | null): Verdict {
  if (run.conclusion === '') return 'running';
  if (run.conclusion !== 'success') return 'fail';
  return /^pass\b/.test((resultText ?? '').trim()) ? 'pass' : 'fail';
}

/** The CIV-ID a branch is about: its name's civ-NNNN, else its commits' first CIV-NNNN. */
export function branchCiv(branch: string, subjects: string[]): string {
  const m = branch.match(/civ-(\d+)/i);
  if (m) return `CIV-${m[1]}`;
  for (const s of subjects) { const c = s.match(/\bCIV-(\d+)\b/); if (c) return `CIV-${c[1]}`; }
  return '';
}

/** One line for the merge message: the oldest commit's subject on the branch, without its "CIV-NNNN: " lead. */
export function branchSummary(subjectsOldestFirst: string[]): string {
  const first = subjectsOldestFirst.find(s => !/^Merge (branch|main|remote-tracking)/.test(s)) ?? subjectsOldestFirst[0] ?? '';
  return first.replace(/^CIV-\d+(?:\s*\(\d+\))?(?:\s*\/\s*CIV-\d+)*\s*[:\-]\s*/, '').replace(/\|/g, '/').trim();
}

/** Linear says a person must act before it ships. */
export const HOLD_STATUSES = new Set(['Waiting on Ryan']);

export interface LinearItem { identifier: string; state: { name: string }; inverseRelations: { nodes: { type: string; issue: { state: { type: string } } }[] } }

/**
 * CIV-6661: each item's status and whether an open item blocks it, from one Linear GraphQL reply; null when it read
 * nothing (HTTP error, an expired key or a rate limit, no item returned), so the caller holds every branch instead of
 * reading an empty map as "nothing held". An item missing from a partial reply is simply absent: its row is held too.
 */
export function parseLinearStatuses(ok: boolean, json: { data?: Record<string, LinearItem | null> | null; errors?: unknown[] } | null): Map<string, { status: string; blocked: boolean }> | null {
  if (!ok || !json?.data || !Object.values(json.data).some(Boolean)) return null;
  const map = new Map<string, { status: string; blocked: boolean }>();
  for (const v of Object.values(json.data)) {
    if (!v) continue;
    const blocked = v.inverseRelations.nodes.some(n => n.type === 'blocks' && !['completed', 'canceled'].includes(n.issue.state.type));
    map.set(v.identifier, { status: v.state.name, blocked });
  }
  return map;
}

export interface RowInput {
  branch: string;
  tip: string;
  subjectsOldestFirst: string[];
  localMain: string;
  /** The newest run whose trial merge checked this tip, with its parsed commit and verdict. */
  check?: { run: AsMergeRun; trial: TrialMerge; verdict: Verdict };
  status?: string;
  blocked?: boolean;
  /** CIV-6661: Linear gave no status for this item (no key, a failed or errored read): it can't be called ready. */
  linearUnread?: boolean;
}

export function buildRow(i: RowInput): BranchRow {
  const civ = branchCiv(i.branch, i.subjectsOldestFirst) || i.check?.trial.civ || '';
  const verdict: Verdict = i.check?.verdict ?? 'none';
  const olderMain = !!i.check && i.check.trial.main !== i.localMain;
  const held = !!i.status && HOLD_STATUSES.has(i.status);
  const blocked = !!i.blocked;
  const unread = verdict === 'pass' && !!i.linearUnread;
  const ready = verdict === 'pass' && !held && !blocked && !unread;
  const notes: string[] = [];
  if (verdict === 'none') notes.push('no as-merge check of this tip');
  if (verdict === 'running') notes.push('check running');
  if (verdict === 'fail') notes.push('as-merge FAIL');
  if (verdict === 'pass' && olderMain) notes.push('older main: passed before the last merge round');
  if (held) notes.push(i.status!);
  if (blocked) notes.push('blocked in Linear');
  if (unread) notes.push('Linear not read: status unknown');
  return {
    branch: i.branch, tip: i.tip, civ, summary: branchSummary(i.subjectsOldestFirst), verdict, run: i.check?.run,
    checkedMain: i.check?.trial.main, olderMain, status: i.status, blocked, ready, note: notes.join('; '),
  };
}

/** merge-ready.sh --batch lines (branch|CIV-ID|summary|area|validated) for the ready rows, oldest PASS first. */
export function batchLines(rows: BranchRow[]): string[] {
  return rows
    .filter(r => r.ready)
    .sort((a, b) => (a.run?.createdAt ?? '').localeCompare(b.run?.createdAt ?? ''))
    .map(r => `${r.branch}|${r.civ}|${r.summary}||`);
}

/** The board: ready first, then the rest, one line each. */
export function boardLines(rows: BranchRow[]): string[] {
  const short = (s?: string) => (s ?? '').slice(0, 9);
  const line = (r: BranchRow) => `${r.ready ? 'READY' : r.verdict === 'pass' ? 'HELD ' : r.verdict.toUpperCase().padEnd(5)}  ${r.civ.padEnd(9)} ${r.branch} (${short(r.tip)})${r.checkedMain ? ` on main ${short(r.checkedMain)}` : ''}${r.note ? ` - ${r.note}` : ''}${r.run ? `  ${r.run.url}` : ''}`;
  const ready = rows.filter(r => r.ready), rest = rows.filter(r => !r.ready);
  return [...ready.map(line), ...(ready.length && rest.length ? [''] : []), ...rest.map(line)];
}

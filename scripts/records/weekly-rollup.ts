/**
 * CIV-5570: the weekly roll-up. Sums one Monday to Sunday week (Toronto) of change records (what the publishes changed:
 * lines added, removed, changed, net, agencies changed, schedule changes vs Atlas fixes) and adds the corrections that
 * come from git and GitHub (fix merges, Atlas-Internal issues closed by a commit, gate holds, agency-settings commits).
 * Read only; writes the one JSON file named by --out.
 *
 *   npx tsx scripts/records/weekly-rollup.ts --records <records/changes dir> --out <file> [--week 2026-W50 | a date]
 *
 * Run from the Atlas checkout (full history). GH_TOKEN reads the Atlas-Internal issues; a source that can't be read is
 * recorded as unavailable with its reason instead of failing the roll-up.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { cliArg } from './cliArg.js';
import type { ChangeRecord } from './changeRecord.js';
import { runWithConcurrency } from '../../pipeline/utils.js';
import { codeTouched, countHolds, countSettingsCommits, isFixPrefix, mergePrefix, parseWeek, previousWeek, rollupRecords, type HoldEntry, type Week } from './weeklyRollup.js';

const INTERNAL_REPO = 'Transit-Atlas/Atlas-Internal';

const run = (cmd: string, args: string[]): string => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

/** Run one source; an unreadable one becomes { unavailable: reason } so the rest of the roll-up still lands. */
async function source<T>(read: () => T | Promise<T>): Promise<T | { unavailable: string }> {
  try { return await read(); } catch (error) { return { unavailable: error instanceof Error ? error.message.split('\n')[0] : String(error) }; }
}

function readRecords(dir: string): ChangeRecord[] {
  const out: ChangeRecord[] = [];
  for (const year of fs.existsSync(dir) ? fs.readdirSync(dir).filter(n => /^\d{4}$/.test(n)) : []) {
    for (const file of fs.readdirSync(path.join(dir, year)).filter(n => n.endsWith('.json'))) {
      out.push(JSON.parse(fs.readFileSync(path.join(dir, year, file), 'utf8')) as ChangeRecord);
    }
  }
  return out;
}

function fixMerges(week: Week) {
  const log = run('git', ['log', 'HEAD', '--first-parent', '--merges', `--since=${week.start.toISOString()}`, `--until=${week.end.toISOString()}`, '--format=%H%x1f%s']);
  const merges = log.split('\n').filter(Boolean).map(l => l.split('\x1f') as [string, string]);
  const byPrefix: Record<string, number> = {};
  let fixTotal = 0, touchingPipeline = 0, touchingMcp = 0, touchingEither = 0;
  for (const [sha, subject] of merges) {
    const prefix = mergePrefix(subject);
    if (!isFixPrefix(prefix)) continue;
    fixTotal++;
    byPrefix[prefix!] = (byPrefix[prefix!] ?? 0) + 1;
    const touched = codeTouched(run('git', ['diff', '--name-only', `${sha}^1`, sha]).split('\n').filter(Boolean));
    if (touched.pipeline) touchingPipeline++;
    if (touched.mcp) touchingMcp++;
    if (touched.pipeline || touched.mcp) touchingEither++;
  }
  return { mergesAll: merges.length, fixMerges: fixTotal, byPrefix, touchingPipeline, touchingMcp, touchingEither };
}

/**
 * Atlas-Internal #2277: a token with no access to issues gets an empty list, not an error, and W50 and W51 were saved as 0
 * closed. #2 was closed on July 6, 2026: if the same search can't find it, the issues are not read and the run fails.
 */
const KNOWN_CLOSED = { number: 2, date: '2026-07-06' };

function checkIssuesRead(): void {
  let found = false;
  try {
    found = (JSON.parse(run('gh', ['issue', 'list', '-R', INTERNAL_REPO, '--state', 'closed', '--search', `closed:${KNOWN_CLOSED.date}`, '--json', 'number', '--limit', '1000'])) as Array<{ number: number }>)
      .some(i => i.number === KNOWN_CLOSED.number);
  } catch { /* the same failure as an empty answer */ }
  if (!found) throw new Error(`Atlas-Internal issues not read: the closed issue #${KNOWN_CLOSED.number} did not come back. Check the token in GH_TOKEN.`);
}

async function internalIssues(week: Week) {
  const list = JSON.parse(run('gh', ['issue', 'list', '-R', INTERNAL_REPO, '--state', 'closed', '--search', `closed:>=${week.startDate}`, '--json', 'number,closedAt,labels', '--limit', '2000'])) as Array<{ number: number; closedAt: string; labels: Array<{ name: string }> }>;
  const closed = list.filter(i => new Date(i.closedAt) >= week.start && new Date(i.closedAt) < week.end);
  const byCommit = await runWithConcurrency(closed.map(i => async () => {
    const out = run('gh', ['api', `repos/${INTERNAL_REPO}/issues/${i.number}/events`, '--paginate', '-q', '[.[] | select(.event == "closed")] | last | .commit_id // ""']).trim();
    return out.split('\n').pop() ?? '';
  }), 4);
  const commits = byCommit.filter(Boolean);
  return { closed: closed.length, closedByCommit: commits.length, distinctCommits: new Set(commits).size, closedByHand: closed.length - commits.length, labelledBug: closed.filter(i => i.labels.some(l => l.name === 'bug')).length };
}

async function main() {
  const records = cliArg('--records'), out = cliArg('--out');
  if (!records || !out) throw new Error('Give --records <dir> and --out <file>.');
  const week = cliArg('--week') ? parseWeek(cliArg('--week')!) : previousWeek(new Date());
  checkIssuesRead();
  const since = `--since=${week.start.toISOString()}`, until = `--until=${week.end.toISOString()}`;
  const summary = {
    version: 1,
    week: { label: week.label, startDate: week.startDate, endDate: week.endDate, timezone: 'America/Toronto' },
    generatedAt: new Date().toISOString(),
    changes: rollupRecords(readRecords(records), week),
    corrections: {
      fixMerges: await source(() => fixMerges(week)),
      internalIssues: await source(() => internalIssues(week)),
      gateHolds: await source(() => countHolds((JSON.parse(fs.readFileSync('config/release-gate-holds.json', 'utf8')) as { holds: HoldEntry[] }).holds, week)),
      agencySettings: await source(() => countSettingsCommits(run('git', ['log', 'HEAD', '--no-merges', since, until, '--format=%x1e%s', '--name-only', '--', 'config/agencies/']))),
      gateApprovalCommits: await source(() => run('git', ['log', 'HEAD', '--no-merges', since, until, '--format=%H', '--', 'config/gate-approvals.json']).split('\n').filter(Boolean).length),
    },
  };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(`Weekly roll-up ${week.label}: ${summary.changes.releases} releases, ${summary.changes.agenciesChanged} agencies changed, net ${summary.changes.total.net}.`);
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });

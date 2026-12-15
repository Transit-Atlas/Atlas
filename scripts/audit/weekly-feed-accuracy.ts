#!/usr/bin/env npx tsx
/**
 * CIV-3312: the weekly feed-accuracy list (pipeline/feedAccuracy.ts), from the outputs of the checks that already run.
 * Read-only: reads the files named below and prints Markdown; the weekly workflow puts it in one GitHub issue.
 *
 *   npx tsx scripts/audit/weekly-feed-accuracy.ts --dir <folder> [--today YYYY-MM-DD] [--issue-body]
 *
 * In <folder>, each optional (a missing or broken file is reported as "Not run this week"):
 *   current-gtfs.json      npm run audit-current-gtfs's stdout (W090–W093 per agency)
 *   validator.json         scripts/audit/validate-changed-feeds.ts --out
 *   identity.json          npm run audit-agency-identity -- --json
 *   expired-sources.json   npm run audit-expired-sources's stdout
 *   grading.json           scripts/audit/gradingDisagreement.ts --from-archive --out (CIV-5853; its own section, counts only)
 * It reads config/release-gate-holds.json, public/data/index.json and shared/data/reported-problems.json itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHoldLog } from '../../pipeline/gateHoldLog.js';
import { fitIssueBody, weeklyAccuracyMarkdown, type ValidatorFinding, type WeeklyAccuracyInput } from '../../pipeline/feedAccuracy.js';
import type { ValidationIssue } from '../../pipeline/validation.js';
import { staleFeedRows, type StaleFeedAgency } from './report-stale-feeds.js';
import { assertKnownFlags } from '../../pipeline/cliFlags.js';
import { arg } from '../lib/cliArg.js';
import { gradingSectionMarkdown } from './gradingDisagreement.js';

const args = process.argv.slice(2);
assertKnownFlags(args, { '--dir': 'value', '--today': 'value', '--issue-body': 'flag' });
const dir = arg('--dir');
if (!dir) throw new Error('Usage: weekly-feed-accuracy.ts --dir <folder> [--today YYYY-MM-DD]');
const today = arg('--today') ?? new Date().toISOString().slice(0, 10);
const notRun: NonNullable<WeeklyAccuracyInput['notRun']> = {};

/** A check's JSON output; its stdout may have log lines before the JSON, which starts at the first line that is "{". */
function readOutput<T>(file: string, key: keyof typeof notRun): T | null {
  const path = join(dir!, file);
  if (!existsSync(path)) { notRun[key] = `no ${file}`; return null; }
  const text = readFileSync(path, 'utf8');
  const start = text.search(/^\{/m);
  try { return JSON.parse(start >= 0 ? text.slice(start) : text) as T; } catch { notRun[key] = `${file} isn't readable`; return null; }
}

const index = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: Array<StaleFeedAgency & { name?: string }> };
const names = Object.fromEntries(index.agencies.map(a => [a.slug, a.name ?? a.slug]));

let holds: WeeklyAccuracyInput['holds'] = null;
try { holds = readHoldLog().holds; } catch (error) { notRun.holds = error instanceof Error ? error.message : String(error); }

const current = readOutput<{ findings?: Array<{ slug: string; validation: { issues: ValidationIssue[] } }> }>('current-gtfs.json', 'tripWarnings');
const validator = readOutput<{ findings: Record<string, ValidatorFinding[]>; failed?: Record<string, string> }>('validator.json', 'validator');
const identity = readOutput<{ rows: NonNullable<WeeklyAccuracyInput['identity']> }>('identity.json', 'identity');
const expiredSources = readOutput<{ results: NonNullable<WeeklyAccuracyInput['expiredSources']> }>('expired-sources.json', 'expiredSources');
const problems = JSON.parse(readFileSync('shared/data/reported-problems.json', 'utf8')) as { trackingIssue: number; problems: unknown[] };

let markdown = weeklyAccuracyMarkdown({
  today, names, holds,
  expired: staleFeedRows(index.agencies),
  tripWarnings: current?.findings ? Object.fromEntries(current.findings.map(f => [f.slug, f.validation.issues])) : null,
  validator: validator?.findings ?? null,
  identity: identity?.rows ?? null,
  expiredSources: expiredSources?.results ?? null,
  reportedProblems: { trackingIssue: problems.trackingIssue, count: problems.problems.length },
  notRun,
});
const failed = Object.entries(validator?.failed ?? {});
if (failed.length) markdown += `\nThe validator couldn't run on: ${failed.map(([slug, why]) => `\`${slug}\` (${why})`).join(', ')}.\n`;
// CIV-5853: the grading disagreement counts, or why they're missing this week.
const gradingPath = join(dir, 'grading.json');
let grading: Parameters<typeof gradingSectionMarkdown>[0] = null;
let gradingNotRun: string | undefined;
if (!existsSync(gradingPath)) gradingNotRun = 'no grading.json';
else try { grading = JSON.parse(readFileSync(gradingPath, 'utf8')); } catch { gradingNotRun = "grading.json isn't readable"; }
markdown += gradingSectionMarkdown(grading, gradingNotRun);
// --issue-body: cut to fit one GitHub issue, pointing to the run page (which gets the full list).
const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: run } = process.env;
process.stdout.write(args.includes('--issue-body') ? fitIssueBody(markdown, server && repo && run ? `${server}/${repo}/actions/runs/${run}` : undefined) : markdown);

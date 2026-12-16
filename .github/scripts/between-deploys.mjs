#!/usr/bin/env node
/**
 * CIV-5857 (Ryan, 2026-12-15, picked 1): "At most every 6 hours, and only when something new has passed its checks." The
 * morning deploy stays; this decides whether main's newest commit also goes live later in the day. Cloudflare's timer
 * (workers/daily-deploy-cron) asks every hour, so a change that lands just after a deploy goes out 6 hours after it.
 *
 * It says no, with the reason, when:
 *   - it is the morning deploy's time (none starts in the 6 hours before it, or between it and 6 hours later);
 *   - any deploy is running, or one started less than 6 hours ago (a hand-started one counts);
 *   - nothing that ships changed since the last deploy that passed, or main's newest commit hasn't passed its checks;
 *   - a refresh, a data release, or a History write is running or waiting (all of them use the data release queue);
 *   - a data release is waiting for the morning deploy: its code and its data go live together then.
 * An answer it can't read stops it with an error; nothing deploys and the next hour asks again.
 *
 *   node .github/scripts/between-deploys.mjs            says whether to deploy (go=true|false in GITHUB_OUTPUT)
 *   node .github/scripts/between-deploys.mjs --start    looks again from inside the queue, starts the deploy, waits for its end
 *
 * Env: GH_TOKEN (actions: write for --start), GITHUB_REPOSITORY, GITHUB_RUN_ID.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEPLOY_FILE = 'vercel-daily-deploy.yml';
/** vercel-daily-deploy.yml's run-name for a deploy this starts, and for a run that only checks the recorder. */
export const BETWEEN_TITLE = 'Site: deploy between mornings';
export const CHECK_ONLY_TITLE = 'Site: recorder check only';
/** The name of the job every commit and pull request must pass (ci.yml). */
export const CHECKS_NAME = 'Type Check · Test · Build';
const HOUR = 3_600_000;
export const GAP_HOURS = 6;
/** GitHub starts a run seconds to minutes after it is asked, so a run an hour-tick apart isn't 5 h 59 min "too soon". */
const START_SLACK_MS = 5 * 60_000;
/** The morning deploy (UTC), as DAILY_DEPLOY_UTC in workers/daily-deploy-cron has it; a test keeps the two equal. */
export const MORNING_UTC = { hour: 10, minute: 5 };

/** Files that never reach the site, the MCP or a Worker. Anything else counts as new: when in doubt, it deploys. */
const NEVER_SHIPS = [/(^|\/)__tests__\//, /\.test\.(ts|tsx|mjs)$/, /^\.github\//, /^(CHANGELOG|README|CLAUDE|AGENTS)\.md$/, /^docs\/(?!legal\/)/, /^scripts\/(ops|__tests__|audit|agents|ci)\//];
export const shippingFiles = files => files.filter(f => !NEVER_SHIPS.some(re => re.test(f)));

/** Hours since the last morning deploy's time: between GAP_HOURS and 24 - GAP_HOURS, a deploy fits without crowding it. */
export function hoursSinceMorning(now) {
  const at = new Date(now);
  const morning = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), MORNING_UTC.hour, MORNING_UTC.minute);
  return ((now - morning + 24 * HOUR) % (24 * HOUR)) / HOUR;
}

/** What can be told from the clock and the deploy runs alone. Null: go on and look at the rest. */
export function timingBlock(deploys, now) {
  const slack = START_SLACK_MS / HOUR;
  const since = hoursSinceMorning(now);
  if (since < GAP_HOURS - slack || since > 24 - GAP_HOURS + slack) return "It is within 6 hours of the morning deploy's time.";
  const real = deploys.filter(d => d.title !== CHECK_ONLY_TITLE);
  const active = real.find(d => d.status !== 'completed');
  if (active) return `A deploy is under way: ${active.url}`;
  const recent = real.find(d => now - Date.parse(d.startedAt) < GAP_HOURS * HOUR - START_SLACK_MS);
  return recent ? `The last deploy started less than 6 hours ago (${recent.startedAt}).` : null;
}

/** The rest. `changed`: files since the last deploy that passed, or null when that can't be told (counts as new). */
export function contentBlock({ changed, passed, queue, pendingRelease }) {
  if (changed && !shippingFiles(changed).length) return 'Nothing that ships has changed since the last deploy.';
  if (!passed) return "main's newest commit hasn't passed its checks.";
  if (queue.length) return `A data job is ${queue[0].status === 'in_progress' ? 'running' : 'waiting'}: ${queue[0].name}.`;
  if (pendingRelease) return 'A data release is waiting for the morning deploy, so the code goes live with it then.';
  return null;
}

/**
 * Whether a commit on main passed its checks: its own push run, or, for a commit an automatic merge made (GitHub runs no
 * push checks for those), its pull request's run, with the commit before it passed the same way.
 * `read(sha)` gives { own: boolean | null, pull: boolean | null, parent: string } (null: no such run).
 */
export function passedChecks(sha, read, depth = 0) {
  const c = read(sha);
  if (c.own !== null) return c.own;
  return c.pull === true && depth < 10 && passedChecks(c.parent, read, depth + 1);
}

const repo = process.env.GITHUB_REPOSITORY ?? 'Transit-Atlas/Atlas';
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
const api = path => JSON.parse(gh('api', `repos/${repo}/${path}`));
const sleep = ms => new Promise(done => setTimeout(done, Number(process.env.BETWEEN_DEPLOYS_SLEEP_MS ?? ms)));

const readDeploys = () => api(`actions/workflows/${DEPLOY_FILE}/runs?branch=main&per_page=30`).workflow_runs.map(r => ({
  id: r.id, title: r.display_title, status: r.status, conclusion: r.conclusion, startedAt: r.run_started_at, sha: r.head_sha, url: r.html_url,
}));

function checkResult(sha) {
  const runs = api(`commits/${sha}/check-runs?check_name=${encodeURIComponent(CHECKS_NAME)}&filter=latest`).check_runs;
  return runs.length ? runs.every(r => r.conclusion === 'success') : null;
}
function readCommit(sha) {
  const own = checkResult(sha);
  if (own !== null) return { own, pull: null, parent: '' };
  const pull = api(`commits/${sha}/pulls`).find(p => p.merge_commit_sha === sha);
  return { own, pull: pull ? checkResult(pull.head.sha) : null, parent: api(`commits/${sha}`).parents[0]?.sha ?? '' };
}

/** Runs in the data release queue, running or waiting, except this one. */
function readQueue() {
  try {
    return api('actions/concurrency_groups/atlas-data-release').group_members
      .filter(m => !String(m.run_html_url ?? '').includes(`/runs/${process.env.GITHUB_RUN_ID}`))
      .map(m => ({ name: m.run_name ?? 'a run', status: m.status }));
  } catch (e) {
    if (String(e.stderr).includes('HTTP 404')) return []; // nobody in the queue
    throw e;
  }
}

function changedSince(base, head) {
  if (!base) return null;
  if (base === head) return [];
  const files = api(`compare/${base}...${head}`).files ?? [];
  return files.length >= 300 ? null : files.map(f => f.filename); // GitHub lists 300 at most
}

/** Why not to deploy now, or null, and the commit looked at. */
function look() {
  const deploys = readDeploys();
  const timing = timingBlock(deploys, Date.now());
  if (timing) return { block: timing };
  const head = api('commits/main').sha;
  const last = deploys.find(d => d.title !== CHECK_ONLY_TITLE && d.conclusion === 'success');
  const block = contentBlock({
    changed: changedSince(last?.sha, head),
    passed: passedChecks(head, readCommit),
    queue: readQueue(),
    pendingRelease: api('actions/artifacts?name=pending-release&per_page=20').artifacts.some(a => !a.expired),
  });
  return { block, head };
}

const say = line => { console.log(line); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`); };

async function main() {
  const { block, head } = look();
  say(block ? `No deploy: ${block}` : `Deploying ${head}: new since the last deploy, and its checks passed.`);
  if (!process.argv.includes('--start')) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `go=${!block}\n`);
    return;
  }
  if (block) return;

  const before = new Set(readDeploys().map(d => d.id));
  gh('workflow', 'run', DEPLOY_FILE, '--repo', repo, '--ref', 'main', '-f', 'between=true');
  // This job holds the data release queue until the deploy has ended, so no refresh or History write begins under it.
  let run;
  for (let tries = 0; !run && tries < 12; tries++) {
    await sleep(10_000);
    run = readDeploys().find(d => !before.has(d.id) && d.title === BETWEEN_TITLE);
  }
  if (!run) throw new Error('GitHub accepted the start, but no deploy shows in the run list after two minutes.');
  say(`Started ${run.url}`);
  for (let tries = 0; tries < 160; tries++) {
    await sleep(30_000);
    const { status, conclusion } = api(`actions/runs/${run.id}`);
    // A failed deploy has its own issue ("Daily deploy failed"), so it isn't reported twice.
    if (status === 'completed') { say(`The deploy ended: ${conclusion}.`); return; }
  }
  throw new Error(`The deploy is still running after 80 minutes: ${run.url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

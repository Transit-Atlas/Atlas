#!/usr/bin/env node
/**
 * CIV-6237: the one place that starts the Monday feed refresh (refresh-feeds.yml, mode=write, every agency). GitHub started
 * its own Monday timer 12 to 18 hours late, so the Cloudflare timer (workers/daily-deploy-cron) now calls this workflow
 * (refresh-monday.yml) on time, and GitHub's timer calls it too, as the backup. Whichever comes first starts the refresh; the
 * other finds it and does nothing, so there are never two in one week.
 *
 * Cloudflare calls it every night, so a broken link shows on any day, but it starts a refresh only from Monday's slot
 * (public/data/feed-refresh.json) to the same time on Tuesday, which covers GitHub's late starts.
 *
 * A full refresh counts whoever started it, and also when it failed: data-landed-check.yml reports that, and a second one the same
 * week is a person's decision. One cancelled while it waited, before any job started, never ran, so it doesn't count.
 *
 *   node .github/scripts/start-weekly-refresh.mjs [--dry-run]     Env: GH_TOKEN (actions: write to start it), GITHUB_REPOSITORY
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REFRESH_FILE = 'refresh-feeds.yml';
/** refresh-feeds.yml's run-name for a run that refreshes every agency and publishes; GitHub's run list carries no inputs. */
export const FULL_REFRESH_TITLE = 'Feeds: full refresh';
const HOUR = 3_600_000, DAY = 24 * HOUR;
const START_WINDOW_MS = DAY;
/** Counts as this week's from a few hours before the slot, so one started by hand on Sunday evening isn't repeated. */
export const WEEK_LEAD_MS = 6 * HOUR;

/** The latest weekly slot of a "minute hour * * weekday" cron (UTC) at or before `now`. */
export function weeklySlot(cron, now) {
  const m = /^(\d+) (\d+) \* \* (\d)$/.exec(cron.trim());
  if (!m) throw new Error(`Not a weekly cron: "${cron}"`);
  const at = new Date(now);
  at.setUTCHours(Number(m[2]), Number(m[1]), 0, 0);
  at.setUTCDate(at.getUTCDate() - ((at.getUTCDay() - Number(m[3]) + 7) % 7));
  return at.getTime() <= now ? at.getTime() : at.getTime() - 7 * DAY;
}

/** Whether a run of refresh-feeds.yml is the full refresh: by its title, or by GitHub's own timer (before CIV-6237). */
export const isFullRefresh = run => run.title === FULL_REFRESH_TITLE || run.event === 'schedule';

/** @param runs {{ id, title, event, createdAt, status, conclusion, url, neverStarted? }[]} Whether to start it, and why. */
export function decide(runs, slot, now) {
  const mine = runs.find(r => isFullRefresh(r) && Date.parse(r.createdAt) >= slot - WEEK_LEAD_MS && !r.neverStarted);
  if (mine) return { start: false, why: `This week's refresh ${mine.status === 'completed' ? `already ran (${mine.conclusion})` : `is under way (${mine.status})`}: ${mine.url}` };
  if (now >= slot + START_WINDOW_MS) return { start: false, why: `Not the time to start one: that is from ${new Date(slot).toISOString().slice(0, 16)} UTC for 24 hours. No refresh was found for this week.` };
  return { start: true, why: "This week's refresh hasn't run." };
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
const repo = process.env.GITHUB_REPOSITORY ?? 'Transit-Atlas/Atlas';
/** `WEEKLY_START_SLEEP_MS` shortens the waits in the test. */
const sleep = ms => new Promise(done => setTimeout(done, Number(process.env.WEEKLY_START_SLEEP_MS ?? ms)));

/** main's refresh-feeds.yml runs since `since`, newest first. */
function readRuns(since) {
  const pages = JSON.parse(gh('api', '--paginate', '--slurp', `repos/${repo}/actions/workflows/${REFRESH_FILE}/runs?branch=main&created=>=${new Date(since).toISOString()}&per_page=100`));
  return pages.flatMap(p => p.workflow_runs).map(r => {
    const run = { id: r.id, title: r.display_title, event: r.event, createdAt: r.created_at, status: r.status, conclusion: r.conclusion, url: r.html_url };
    if (r.conclusion === 'cancelled' && isFullRefresh(run)) run.neverStarted = JSON.parse(gh('api', `repos/${repo}/actions/runs/${r.id}/jobs`)).jobs.every(j => !j.steps?.length);
    return run;
  });
}

/** Runs waiting for the data release queue: starting the refresh would cancel the one that waits (GitHub keeps one). */
function waitingForRelease() {
  try {
    return JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/concurrency_groups/atlas-data-release`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })).group_members.filter(m => m.status !== 'in_progress');
  } catch (e) {
    if (String(e.stderr).includes('HTTP 404')) return []; // nobody in the queue
    throw e;
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const slot = weeklySlot(JSON.parse(readFileSync('public/data/feed-refresh.json', 'utf8')).scheduleCron, Date.now());
  const look = () => decide(readRuns(slot - WEEK_LEAD_MS), slot, Date.now());
  let decision = look();
  console.log(decision.why);
  if (!decision.start) return;
  if (dryRun) { console.log(`Dry run: would start the refresh. Waiting in its queue now: ${waitingForRelease().length}.`); return; }

  for (let tries = 0; waitingForRelease().length; tries++) {
    if (tries === 24) throw new Error('Another run has waited two hours for the data release queue, and starting the refresh would cancel it. Not started.');
    if (!tries) console.log('Another run is waiting for the data release queue. Waiting for it to begin first.');
    await sleep(5 * 60_000);
  }
  decision = look();
  if (!decision.start) { console.log(decision.why); return; }
  gh('workflow', 'run', REFRESH_FILE, '--repo', repo, '--ref', 'main', '-f', 'mode=write');
  // The other timer's call waits for this one (refresh-monday.yml's group), so it must be in the list before this ends.
  for (let tries = 0; tries < 12; tries++) {
    await sleep(10_000);
    decision = look();
    if (!decision.start) { console.log(`Started. ${decision.why}`); return; }
  }
  throw new Error('GitHub accepted the start, but no refresh shows in the run list after two minutes.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

#!/usr/bin/env node
/**
 * CIV-4642 (Ryan: "need to make sure this does not happen again"; the 12-07 refresh, Atlas-Internal#1320): a refresh or
 * rebuild that built gated data which hasn't gone live is flagged the same day. Read-only: GitHub's run and pull request
 * lists, and the live data pointer. Finds:
 *   - a write run whose publish step failed, or was skipped after the build went ahead;
 *   - a pending-release publish run cancelled while waiting, or whose publish step failed, while its pending
 *     release is still waiting (a waiting run is replaced by the next run in the shared data-release queue);
 *   - a bot data pull request closed without merging, or open and conflicting;
 *   - a live data release older than the weekly refresh allows (a publish that never ran);
 *   - on-demand zone config changed on main after the live beta on-demand release was built, a day after the change
 *     (the daily deploy publishes it, CIV-4640; a failed publish there only prints an error).
 * CIV-7431: first says which release is live, the run that published it and when, on a quiet day too.
 * Prints each problem and exits 1 when there is any, so the scheduled check fails; the workflow then files an issue.
 *
 *   node .github/scripts/check-data-landed.mjs            # GH_TOKEN and GITHUB_REPOSITORY from the environment
 */
import '../../scripts/ops/count-reads.mjs';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

/** How far back runs and pull requests are read: a day, with slack for a run that started late. */
export const LOOKBACK_HOURS = 36;
/** A conflicting pull request open this long is flagged (the run's own rebuild gets the first try, CIV-4641). */
export const CONFLICT_GRACE_HOURS = 3;
/** The weekly refresh publishes every 7 days; a live release older than this means a publish didn't run. */
export const MAX_RELEASE_AGE_DAYS = 8;
/** The data workflows, the step that makes their release live, and the step only their no-write mode runs. */
export const DATA_WORKFLOWS = [
  { file: 'refresh-feeds.yml', publish: 'Publish verified data release', noWrite: 'Summarize the no-write run' },
  { file: 'rebuild-release.yml', publish: 'Publish the verified data release', noWrite: null },
  { file: 'publish-pending-release.yml', publish: 'Publish the pending release', noWrite: null, pending: true },
];
/** Every workflow that can make a release live, for naming the one that did: the data workflows, and the by-hand publish of a release already built. */
export const PUBLISH_WORKFLOWS = [...DATA_WORKFLOWS, { file: 'publish-built-release.yml', publish: 'Publish the built release' }];
/** A run can start this long before the release it builds is stamped, so publishing runs are read from this far before it. */
const PUBLISH_LEAD_HOURS = 24;
/** Branches whose pull requests carry a data run's config (feed versions and dates) or its pages. */
export const DATA_BRANCHES = ['automation/weekly-gtfs-refresh', 'automation/reprocess-metadata', 'automation/agency-pages'];
/**
 * CIV-5557: the agency pages' branch and file. A pages pull request is closed on purpose when a newer one replaces it
 * (#2375 for release-mxm8pu00, closed for #2378's release-mxmlccrp), so it is flagged only when main's pages are not
 * newer. The config branches keep the strict rule: their feed versions and dates exist only in their own pull request.
 */
export const PAGES_BRANCH = 'automation/agency-pages';
export const PAGES_FILE = 'shared/data/agency-pages.json';

/** Whether main's pages (releaseId, generatedAt) were generated after the pull request's, so the pull request is superseded. Exported for the test. */
export function pagesSuperseded(prPages, mainPages) {
  const pr = Date.parse(prPages?.generatedAt ?? ''), main = Date.parse(mainPages?.generatedAt ?? '');
  return Number.isFinite(pr) && Number.isFinite(main) && main > pr;
}

/**
 * The on-demand beta release (CIV-4640): where it lives and the config it is built from. Copies of shared values a guard
 * test keeps equal (DEFAULT_BETA_R2_PUBLIC_URL, ON_DEMAND_PREFIX), since this plain script can't import the TypeScript.
 */
export const ON_DEMAND_BETA_URL = 'https://pub-5f1c48f86b024c42a8d174a4a5dd69ca.r2.dev';
export const ON_DEMAND_PREFIX = 'atlas/on-demand';
export const ON_DEMAND_CONFIG_DIR = 'config/on-demand';
/** A change waits for the next daily deploy (10:05 UTC), so it is flagged only once it is older than a day and a bit. */
export const ON_DEMAND_GRACE_HOURS = 26;

const hoursSince = (iso, now) => (now - Date.parse(iso)) / 3_600_000;

/**
 * A run's problem, or null. `steps` are every job's steps of the run; `liveSince` is when the live release was built.
 * A release built after the run started is that run's (published later from a pending release, CIV-4641) or newer, so
 * the run's data is live or superseded. Exported for the test.
 */
/** A job log's text without terminal escape sequences (colours, cursor moves, OSC links), which split its words. */
export function stripEscapes(text) {
  return String(text ?? '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-Z\\-_]/g, '');
}

/**
 * CIV-5020: the release gate's hold, read from the publish job's log: the agencies it blocked and each one's held flags
 * (not the ones a reviewed allow covered). Null when the log shows no gate hold. Exported for the test.
 * Older logs say RED where the report now says held, so both spellings read here.
 */
export function gateHold(logText) {
  const text = stripEscapes(logText);
  const blocked = text.match(/Blocked: ([a-z0-9, -]+)/)?.[1]?.split(',').map(s => s.trim()).filter(Boolean) ?? [];
  if (!blocked.length) return null;
  const flags = new Map(blocked.map(slug => [slug, []]));
  // The gate report can print twice in one log (the refresh's own gate, then publish's): each flag is named once.
  for (const m of text.matchAll(/(?:RED|held) ([a-z0-9-]+): ([a-z-]+) - ([^\n]*)/g)) {
    const list = flags.get(m[1]);
    const flag = `${m[2]}: ${m[3].trim()}`;
    if (list && !list.includes(flag)) list.push(flag);
  }
  return { blocked, flags };
}

/** How a gate hold reads in the alert: each held agency with its held flags, said as a decision waiting, not a failure. */
export function holdText(hold) {
  return hold.blocked.map(slug => `${slug} (${(hold.flags.get(slug) ?? []).join('; ') || 'held flags'})`).join(', ');
}

export function runProblem(workflow, run, steps, liveSince = null, hold = null, pendingWaiting = null) {
  if (run.status !== 'completed') return null;
  if (liveSince && Date.parse(liveSince) >= Date.parse(run.created_at)) return null;
  // A pending-release run only matters while its artifact is still waiting: published, dropped as stale or superseded
  // by a newer pending release, there is nothing left for it to publish. Unknown (the artifact list couldn't be read) still flags.
  if (workflow.pending && pendingWaiting === false) return null;
  // GitHub keeps one waiting run per concurrency group: a publish-pending run waiting in atlas-data-release is cancelled
  // unstarted when another data-release run replaces it, so it never publishes.
  if (workflow.pending && run.conclusion === 'cancelled') return `${workflow.file} run ${run.id} (${run.created_at}): cancelled before it published, so the pending release it was to publish has not gone live from this run. A waiting run in the shared atlas-data-release queue is cancelled unstarted when another data-release run replaces it; check for a pending release still waiting. ${run.html_url}`;
  // CIV-6237: a refresh's title says what it was (refresh-feeds.yml's run-name), so one that stopped before its first real
  // step, or ran into its time limit (GitHub calls that cancelled), is named as well.
  const writeRefresh = workflow.file === 'refresh-feeds.yml' && /^Feeds: (full refresh|some agencies)$/.test(run.display_title ?? '');
  const publish = steps.find(s => s.name === workflow.publish);
  if (writeRefresh && run.conclusion !== 'success' && (!publish || publish.conclusion === 'cancelled' || (publish.conclusion === 'skipped' && run.conclusion !== 'failure'))) {
    return `${workflow.file} run ${run.id} (${run.created_at}): ${run.display_title === 'Feeds: full refresh' ? 'the full refresh' : 'the refresh'} ended (${run.conclusion}) before it published, so its data isn't live. A refresh that failed isn't started again by itself: start one by hand if it's needed. ${run.html_url}`;
  }
  if (!publish) return null;
  const noWrite = workflow.noWrite ? steps.find(s => s.name === workflow.noWrite) : null;
  if (noWrite && noWrite.conclusion === 'success') return null; // a no-write run publishes nothing by design
  // CIV-5020: a release gate hold isn't a failed publish: it waits on a review of the held agencies' held flags.
  if (publish.conclusion === 'failure' && hold) return `${workflow.file} run ${run.id} (${run.created_at}): held by the release gate, not failed: ${holdText(hold)}. Its data isn't live until each held agency's feed is fixed or its held flags are reviewed. ${run.html_url}`;
  if (publish.conclusion === 'failure') return `${workflow.file} run ${run.id} (${run.created_at}): the publish step failed, so its data isn't live (a refresh refused only for the live code publishes after the next daily deploy). ${run.html_url}`;
  if (publish.conclusion === 'skipped' && run.conclusion === 'failure') return `${workflow.file} run ${run.id} (${run.created_at}): the run failed before its publish step, so its data isn't live. ${run.html_url}`;
  return null;
}

/**
 * A data pull request's problem, or null. `pages`: for a pages pull request, its own and main's pages header
 * ({ pr, main }), so one superseded by newer pages on main isn't flagged (CIV-5557). Exported for the test.
 */
export function prProblem(pr, now, pages = null) {
  if (pr.headRefName === PAGES_BRANCH && pagesSuperseded(pages?.pr, pages?.main)) return null;
  if (pr.state === 'CLOSED' && !pr.mergedAt && hoursSince(pr.closedAt, now) <= LOOKBACK_HOURS) {
    return `Pull request #${pr.number} (${pr.headRefName}) was closed without merging: the feed versions and dates it carried aren't on main. ${pr.url}`;
  }
  if (pr.state === 'OPEN' && pr.mergeable === 'CONFLICTING' && hoursSince(pr.createdAt, now) >= CONFLICT_GRACE_HOURS) {
    return `Pull request #${pr.number} (${pr.headRefName}) conflicts with main and can't merge. Rebuild it with .github/scripts/rebase-refresh-pr.mjs; don't close it. ${pr.url}`;
  }
  return null;
}

/** The live release's problem, or null. Exported for the test. */
export function releaseProblem(pointer, now, readError = null) {
  if (!pointer?.generatedAt) return `The live data pointer (atlas/release.json) could not be read${readError ? ` (${readError})` : ''}.`;
  const days = hoursSince(pointer.generatedAt, now) / 24;
  return days > MAX_RELEASE_AGE_DAYS ? `The live data release ${pointer.releaseId} is ${Math.floor(days)} days old: no refresh has gone live in over ${MAX_RELEASE_AGE_DAYS} days.` : null;
}

export const utc = iso => `${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** CIV-7431: a run's publish ({ url, publishedAt }), or null when its publish step didn't run or didn't succeed: a green run can have published nothing. Exported for the test. */
export function runPublish(workflow, run, steps) {
  const step = steps.find(s => s.name === workflow.publish && s.conclusion === 'success' && s.completed_at);
  return step ? { url: run.html_url, publishedAt: step.completed_at } : null;
}

/**
 * The publish that made the release `pointer` names live: the first to finish after the release was built (a later one would have
 * made a newer release live), or null. Exported for the weekly starter and the test.
 */
export function publisherOf(pointer, publishes) {
  const built = Date.parse(pointer?.generatedAt ?? '');
  return publishes.filter(p => Date.parse(p.publishedAt) >= built).sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt))[0] ?? null;
}

/** "Live release X, built T, published by <run> at T", from publisherOf's runs; `publishes` is null when they couldn't be read. */
export function liveLine(pointer, publishes) {
  if (!pointer?.generatedAt) return "The live release couldn't be read.";
  const by = publishes && publisherOf(pointer, publishes);
  const who = by ? `published by ${by.url} at ${utc(by.publishedAt)}` : publishes ? 'and no run that published it was found' : "and the runs that could have published it couldn't be read";
  return `Live release ${pointer.releaseId}, built ${utc(pointer.generatedAt)}, ${who}.`;
}

/** The on-demand release's problem, or null: `changedAt` is main's last commit to the zone config. Exported for the test. */
export function onDemandProblem(manifest, changedAt, now) {
  if (!manifest?.generatedAt) return `The on-demand beta release (${ON_DEMAND_PREFIX}/manifest.json) could not be read.`;
  if (!changedAt || Date.parse(changedAt) <= Date.parse(manifest.generatedAt) || hoursSince(changedAt, now) < ON_DEMAND_GRACE_HOURS) return null;
  return `On-demand zone config changed on main at ${changedAt}, but the live beta release ${manifest.version} was built at ${manifest.generatedAt}: the daily deploy's on-demand publish hasn't put it live (CIV-4640).`;
}

/**
 * CIV-4943: the live data pointer. GitHub runners get HTTP 403 from the public URL (CIV-3971), so every daily check said the
 * pointer "could not be read" and failed: a check that fails every day hides the day it matters. The workflow reads it
 * through the R2 API into `file` first; the public URL is only the fallback (a local run). Exported for the test.
 */
export async function readPointer(file, publicUrl, fetchImpl = fetch) {
  if (file && existsSync(file)) {
    try { return { pointer: JSON.parse(readFileSync(file, 'utf8')), error: null }; } catch { return { pointer: null, error: `unreadable ${file}` }; }
  }
  const base = (publicUrl || 'https://data.transitatlas.fyi').replace(/\/$/, '');
  try {
    const r = await fetchImpl(`${base}/atlas/release.json`, { cache: 'no-store' });
    return r.ok ? { pointer: await r.json(), error: null } : { pointer: null, error: `HTTP ${r.status} from the public URL` };
  } catch (e) {
    return { pointer: null, error: String(e?.message ?? e) };
  }
}

const gh = (...args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
/** CIV-7431: every publish since the live release was built, or null when GitHub couldn't be read: naming the run never fails the check. */
export function readPublishes(repo, pointer, read = gh) {
  if (!pointer?.generatedAt) return [];
  const since = new Date(Date.parse(pointer.generatedAt) - PUBLISH_LEAD_HOURS * 3_600_000).toISOString();
  try {
    return PUBLISH_WORKFLOWS.flatMap(wf => read('api', '--paginate', '--slurp', `repos/${repo}/actions/workflows/${wf.file}/runs?branch=main&created=>=${since}&per_page=100`)
      .flatMap(page => page.workflow_runs ?? [])
      .filter(run => Date.parse(run.updated_at) >= Date.parse(pointer.generatedAt))
      .map(run => runPublish(wf, run, (read('api', `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs ?? []).flatMap(j => j.steps ?? [])))
      .filter(Boolean));
  } catch { return null; }
}
/** CIV-5557: a pages pull request's pages header at its head commit (still readable after the branch is gone), or null. */
function prPagesHeader(repo, sha) {
  if (!sha) return null;
  try { const { releaseId, generatedAt } = gh('api', `repos/${repo}/contents/${PAGES_FILE}?ref=${sha}`, '-H', 'Accept: application/vnd.github.raw'); return { releaseId, generatedAt }; } catch { return null; }
}
/**
 * A job's log text, or '' when it can't be read (an expired log reads as no hold). CIV-5020: fetched over the API, not
 * with `gh api`, which refuses to print a log holding terminal escape sequences (the gate report is coloured), so every
 * hold read as no hold. The token is the job's GH_TOKEN, or the local gh login.
 */
export async function jobLog(repo, jobId, { token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN, fetchImpl = fetch } = {}) {
  try {
    const auth = token ?? execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
    const res = await fetchImpl(`https://api.github.com/repos/${repo}/actions/jobs/${jobId}/logs`, {
      headers: { Authorization: `Bearer ${auth}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      redirect: 'follow',
    });
    return res.ok ? await res.text() : '';
  } catch {
    return '';
  }
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY ?? 'Transit-Atlas/Atlas';
  const now = Date.now();
  const since = new Date(now - LOOKBACK_HOURS * 3_600_000).toISOString();
  const problems = [];
  const { pointer, error: pointerError } = await readPointer(process.env.RELEASE_POINTER_FILE, process.env.R2_PUBLIC_URL);
  const live = liveLine(pointer, readPublishes(repo, pointer));
  console.log(live);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${live}\n`);
  // Whether a pending release is still waiting (an unexpired pending-release artifact), for the publish-pending runs
  // below. Null when the list can't be read, so those runs still flag.
  let pendingWaiting = null;
  try {
    const artifacts = gh('api', `repos/${repo}/actions/artifacts?name=pending-release&per_page=20`).artifacts ?? [];
    pendingWaiting = artifacts.some(a => !a.expired);
  } catch { pendingWaiting = null; }
  for (const wf of DATA_WORKFLOWS) {
    const runs = gh('api', `repos/${repo}/actions/workflows/${wf.file}/runs?created=>=${since}&per_page=50`).workflow_runs ?? [];
    for (const run of runs) {
      const jobs = gh('api', `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`).jobs ?? [];
      // The job whose publish step failed: its log says whether the release gate held the release (CIV-5020).
      const failedJob = jobs.find(j => (j.steps ?? []).some(s => s.name === wf.publish && s.conclusion === 'failure'));
      const hold = failedJob ? gateHold(await jobLog(repo, failedJob.id)) : null;
      const p = runProblem(wf, run, jobs.flatMap(j => j.steps ?? []), pointer?.generatedAt ?? null, hold, pendingWaiting);
      if (p) problems.push(p);
    }
  }
  // CIV-5557: main's pages header, from this checkout of main (the workflow checks it out).
  const mainPages = (() => { try { const { releaseId, generatedAt } = JSON.parse(readFileSync(PAGES_FILE, 'utf8')); return { releaseId, generatedAt }; } catch { return null; } })();
  for (const branch of DATA_BRANCHES) {
    const prs = gh('pr', 'list', '--repo', repo, '--head', branch, '--state', 'all', '--limit', '10', '--json', 'number,state,mergedAt,closedAt,createdAt,mergeable,headRefName,headRefOid,url');
    for (const pr of prs) {
      const pages = branch === PAGES_BRANCH ? { pr: prPagesHeader(repo, pr.headRefOid), main: mainPages } : null;
      const p = prProblem(pr, now, pages);
      if (p) problems.push(p);
    }
  }
  const rp = releaseProblem(pointer, now, pointerError);
  if (rp) problems.push(rp);
  const onDemand = await fetch(`${ON_DEMAND_BETA_URL}/${ON_DEMAND_PREFIX}/manifest.json`, { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const changedAt = gh('api', `repos/${repo}/commits?sha=main&path=${ON_DEMAND_CONFIG_DIR}&per_page=1`)[0]?.commit?.committer?.date ?? null;
  const op = onDemandProblem(onDemand, changedAt, now);
  if (op) problems.push(op);
  const body = problems.map(p => `- ${p}`).join('\n');
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `problems<<EOF\n${body}\nEOF\n`, { flag: 'a' });
  if (!problems.length) { console.log('Every data run in the last day went live, and the live release is current.'); return; }
  console.log(`Data that hasn't gone live:\n${body}`);
  process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();

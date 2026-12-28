/**
 * CIV-4652: the monthly website link check (.github/workflows/agency-link-check.yml). Read-only: it checks every agency's
 * websiteUrl (config/agencies/) and every link in the on-demand configs (config/on-demand/) with the expired-feed finder's
 * link check (checkLink, never a copy), then keeps one issue in the issues repo, "Agency website links that no longer
 * work": opened or updated while any link is dead or redirected, closed when none are. The run goes red while any link
 * is dead. Feed links are not checked here; the weekly refresh checks those.
 *
 *   npx tsx scripts/ops/agency-link-check.ts [--dry-run]   (--dry-run: print the result and what it would post; post nothing)
 */
import '../../shared/count-reads.mjs';
import { resolve } from 'node:path';
import { loadOnDemandSources, type OnDemandSource } from '../../shared/onDemand/onDemandSources.ts';
import { runWithConcurrency } from '../../pipeline/utils.ts';
import { githubRepoFetch } from '../agents/lib/github.ts';
import { readAgencyConfigs } from '../audit/agencyExceptions.ts';
import { normalizedUrl } from '../audit/expired-feed-links/agencies.ts';
import { checkLinkAnswer } from '../audit/expired-feed-links/linkCheck.ts';
import type { LinkCheck } from '../audit/expired-feed-links/types.ts';
import { ranDirectly } from '../lib/ranDirectly.ts';

export const LINK_ISSUE_TITLE = 'Agency website links that no longer work';
const CONCURRENCY = 8;

/** One link to check and where Atlas uses it ("dart website", "barrie on-demand"). */
export interface LinkTarget { url: string; usedBy: string[]; }

/** Every agency website and on-demand config link, one entry per link (compared normalised), sorted by link. */
export function collectLinks(agencies: ReadonlyArray<Record<string, unknown>>, onDemand: readonly OnDemandSource[]): LinkTarget[] {
  const byUrl = new Map<string, LinkTarget>();
  const add = (url: unknown, use: string) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) return;
    const key = normalizedUrl(url);
    const entry = byUrl.get(key) ?? byUrl.set(key, { url: url.trim(), usedBy: [] }).get(key)!;
    if (!entry.usedBy.includes(use)) entry.usedBy.push(use);
  };
  for (const agency of agencies) add(agency.websiteUrl, `${String(agency.slug)} website`);
  for (const source of onDemand) {
    const use = `${source.slug} on-demand`;
    add(source.area.sourceUrl, use);
    for (const zone of Object.values(source.area.zoneMetadata ?? {})) {
      const meta = zone as { sourceUrl?: unknown; hoursSource?: { url?: unknown } };
      add(meta.sourceUrl, use);
      add(meta.hoursSource?.url, use);
    }
    for (const feature of [...(source.features ?? []), ...(source.stopFeatures ?? [])]) add(feature.properties?.sourceUrl, use);
  }
  return [...byUrl.values()].sort((a, b) => a.url.localeCompare(b.url));
}

export interface LinkResult extends LinkTarget { check: LinkCheck; httpStatus?: number; finalUrl?: string; }

/** Answers a site gives an automated check it blocks (or rate-limits): the page may well work for a rider. */
const BLOCKED_STATUSES = new Set([401, 403, 429]);
/** Asked for anything but a timetable, any answered 2xx counts as working, a zip (an on-demand zone file) included. */
export const isBlocked = (r: LinkResult) => r.httpStatus !== undefined && BLOCKED_STATUSES.has(r.httpStatus);
export const isDead = (r: LinkResult) => !isBlocked(r) && !(r.httpStatus !== undefined && r.httpStatus >= 200 && r.httpStatus < 300);
/** Host without "www.", path without a trailing slash: http to https or adding "www." is not a move. */
const place = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return url;
  }
};
export const isRedirected = (r: LinkResult) => !isDead(r) && !isBlocked(r) && !!r.finalUrl && place(r.finalUrl) !== place(r.url);

export function linkCheckIssueBody(results: readonly LinkResult[], runUrl?: string): string {
  const dead = results.filter(isDead);
  const moved = results.filter(isRedirected);
  const blocked = results.filter(isBlocked);
  const line = (r: LinkResult, extra: string) => `- ${r.url} (${r.usedBy.join(', ')}): ${extra}`;
  return [
    `The monthly website link check (CIV-4652) checked ${results.length} links: agency websites and on-demand config links.`,
    '',
    `## Dead (${dead.length})`,
    ...(dead.length ? dead.map(r => line(r, r.check.detail)) : ['None.']),
    '',
    `## Redirected (${moved.length})`,
    ...(moved.length ? moved.map(r => line(r, `now goes to ${r.finalUrl}`)) : ['None.']),
    '',
    `## Blocked the check (${blocked.length})`,
    'These sites turned away an automated check (HTTP 401, 403 or 429). They may work in a browser; open one to be sure.',
    ...(blocked.length ? blocked.map(r => line(r, r.check.detail)) : ['None.']),
    '',
    ...(runUrl ? [`Run: ${runUrl}`, ''] : []),
    'This issue is updated each month and closes itself when no link is dead or redirected.',
  ].join('\n');
}

export type IssueAction = 'open' | 'update' | 'close' | 'none';

/** What to do with the one issue: open or update it while anything is dead or redirected, close it when nothing is. */
export function linkCheckIssueAction(results: readonly LinkResult[], issueOpen: boolean): IssueAction {
  const anything = results.some(r => isDead(r) || isRedirected(r));
  if (anything) return issueOpen ? 'update' : 'open';
  return issueOpen ? 'close' : 'none';
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const targets = collectLinks(readAgencyConfigs(resolve('config/agencies')), loadOnDemandSources());
  const results = await runWithConcurrency(targets.map(t => async (): Promise<LinkResult> => ({ ...t, ...(await checkLinkAnswer(t.url)) })), CONCURRENCY);
  const dead = results.filter(isDead);
  const moved = results.filter(isRedirected);
  console.log(`Checked ${results.length} links: ${dead.length} dead, ${moved.length} redirected, ${results.filter(isBlocked).length} blocked the check.`);
  for (const r of dead) console.log(`DEAD ${r.url} (${r.usedBy.join(', ')}): ${r.check.detail}`);

  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : undefined;
  const body = linkCheckIssueBody(results, runUrl);
  const open = dryRun ? null : ((await (await githubRepoFetch('/issues?state=open&per_page=100')).json()) as { number: number; title: string; pull_request?: unknown }[])
    .find(i => !i.pull_request && i.title === LINK_ISSUE_TITLE) ?? null;
  const action = linkCheckIssueAction(results, open !== null);
  if (dryRun) {
    console.log(`Would ${action === 'none' ? 'do nothing' : `${action} the issue`}.\n\n${body}`);
  } else if (action === 'open') {
    const created = (await (await githubRepoFetch('/issues', { method: 'POST', body: JSON.stringify({ title: LINK_ISSUE_TITLE, body }) })).json()) as { number: number };
    console.log(`Opened #${created.number}.`);
  } else if (action === 'update' && open) {
    await githubRepoFetch(`/issues/${open.number}`, { method: 'PATCH', body: JSON.stringify({ body }) });
    console.log(`Updated #${open.number}.`);
  } else if (action === 'close' && open) {
    await githubRepoFetch(`/issues/${open.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `Every link works again.${runUrl ? ` Run: ${runUrl}` : ''}` }) });
    await githubRepoFetch(`/issues/${open.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
    console.log(`Closed #${open.number}.`);
  }
  // Red while any link is dead (CIV-4652); a redirect alone is listed but keeps the run green.
  if (dead.length) process.exitCode = 1;
}

if (ranDirectly(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
}

/**
 * CIV-4710: the one-issue alarm the uptime check (CIV-3834) and the daily health check share. Each keeps one open issue
 * in the private issues repo, found by its title: opened when something is wrong, updated (body plus a comment) when what
 * is wrong changes, closed with a comment when all is well.
 */
import { githubRepoFetch } from '../agents/lib/github.ts';

export type OneIssueAction = 'none' | 'open' | 'update' | 'close';
export interface OpenIssue { number: number; body: string | null }

/**
 * The hidden line each of these alarms writes in its issue. An issue with one opens and closes itself with the check, so it
 * isn't a bug anyone traces (CIV-7185).
 */
export const ALARM_MARKER = /<!-- (?:uptime-down|health-problems|schedule-watch|timed-jobs-failed|r2-ops-check|site-traffic|failed-steps|lines-back-check|named-cards-check|rebuild-waits|private-note|feed-page-links): /;

/** The open issue with this title, or null. */
export async function findOpenIssueByTitle(title: string): Promise<OpenIssue | null> {
  const issues = (await (await githubRepoFetch('/issues?state=open&per_page=100')).json()) as { number: number; title: string; body: string | null; pull_request?: unknown }[];
  return issues.find(i => !i.pull_request && i.title === title) ?? null;
}

/** Whether an issue with this title was ever opened since `since` (YYYY-MM-DD), open or closed (CIV-8098). */
export async function issueTitleUsed(title: string, since: string, read: (path: string) => Promise<Response> = githubRepoFetch): Promise<boolean> {
  for (let page = 1; ; page++) {
    const issues = (await (await read(`/issues?state=all&since=${since}T00:00:00Z&per_page=100&page=${page}`)).json()) as { title: string; pull_request?: unknown }[];
    if (issues.some(i => !i.pull_request && i.title === title)) return true;
    if (issues.length < 100) return false;
  }
}

/**
 * What to do with the one issue: open it when something is wrong and none is open, update it only when the list of what
 * is wrong changes, close it when all is well. `before` is the list the open issue names (its marker), null with none open.
 */
export function oneIssueAction(now: readonly string[], before: readonly string[] | null): OneIssueAction {
  const sorted = [...now].sort();
  if (before === null) return sorted.length ? 'open' : 'none';
  if (!sorted.length) return 'close';
  return [...before].sort().join('|') === sorted.join('|') ? 'none' : 'update';
}

/** Carries out the action on the one issue; `updateNote` and `closeNote` are the comments posted with an update and a close. */
export async function applyIssueAction(action: OneIssueAction, opts: { title: string; body: string; open: OpenIssue | null; updateNote: string; closeNote: string }): Promise<void> {
  const { title, body, open } = opts;
  if (action === 'open') {
    const created = (await (await githubRepoFetch('/issues', { method: 'POST', body: JSON.stringify({ title, body }) })).json()) as { number: number };
    console.log(`Opened #${created.number}.`);
  } else if (action === 'update' && open) {
    await githubRepoFetch(`/issues/${open.number}`, { method: 'PATCH', body: JSON.stringify({ body }) });
    await githubRepoFetch(`/issues/${open.number}/comments`, { method: 'POST', body: JSON.stringify({ body: opts.updateNote }) });
    console.log(`Updated #${open.number}.`);
  } else if (action === 'close' && open) {
    await githubRepoFetch(`/issues/${open.number}/comments`, { method: 'POST', body: JSON.stringify({ body: opts.closeNote }) });
    await githubRepoFetch(`/issues/${open.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
    console.log(`Closed #${open.number}: ${opts.closeNote}`);
  }
}

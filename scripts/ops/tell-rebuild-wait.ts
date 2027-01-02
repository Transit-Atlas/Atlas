/**
 * CIV-7793: the daily feed check starts no refresh while a rebuild is built but not live (up to 3 days), and the run stays green. This keeps one
 * open issue in the private issues repo saying so from the first day, with the rebuild and the ways out; it closes itself when the wait ends.
 *
 *   REBUILD_WAIT="<why, from release-day-limit --report, or empty>" npx tsx scripts/ops/tell-rebuild-wait.ts
 *
 * Env: REBUILD_WAIT, REBUILD_CHECKED ("true" when release-day-limit got as far as looking), ISSUES_TOKEN, RUN_URL.
 */
import { ranDirectly } from '../lib/ranDirectly.ts';
import { applyIssueAction, findOpenIssueByTitle, oneIssueAction, type OneIssueAction } from './oneIssue.ts';

export const REBUILD_WAIT_TITLE = "Daily refreshes are waiting for a rebuild that isn't live";

/** What waits, for the marker: the release, or the run where no file of it went up. */
export const waitingFor = (wait: string): string[] => {
  if (!wait) return [];
  return [/^(release-[a-z0-9]+)/.exec(wait)?.[1] ?? /\brun (\d+)\b/.exec(wait)?.[1] ?? 'a rebuild'];
};

export const waitBody = (wait: string, runUrl: string): string => [
  wait, '', `Run: ${runUrl}`, '', 'This issue closes itself at the first daily check where no rebuild is waiting.', `<!-- rebuild-waits: ${waitingFor(wait).join('')} -->`,
].join('\n');

export const waitedBefore = (body: string | null): string[] => [/<!-- rebuild-waits: (.*?) -->/.exec(body ?? '')?.[1] ?? ''].filter(Boolean);

/** Nothing is said on a day the limit answered before it looked for a rebuild: an open issue stays as it is. */
export const waitAction = (checked: boolean, wait: string, before: readonly string[] | null): OneIssueAction => (checked ? oneIssueAction(waitingFor(wait), before) : 'none');

async function main(): Promise<void> {
  const wait = (process.env.REBUILD_WAIT ?? '').trim(), runUrl = process.env.RUN_URL ?? 'not given';
  const open = await findOpenIssueByTitle(REBUILD_WAIT_TITLE);
  const action = waitAction(process.env.REBUILD_CHECKED === 'true', wait, open ? waitedBefore(open.body) : null);
  console.log(wait || 'No rebuild is waiting.');
  await applyIssueAction(action, { title: REBUILD_WAIT_TITLE, open, body: waitBody(wait, runUrl), updateNote: `${wait} Run: ${runUrl}`, closeNote: `No rebuild holds the daily refreshes any more: it went live, a newer release did, or its 3 days ran out, and then it never went live. ${runUrl}` });
}

if (ranDirectly(import.meta.url)) await main();

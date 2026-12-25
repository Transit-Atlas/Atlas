import type { LinearClient } from '../../../shared/linearClient';
import { countText } from '../../../shared/numberText';
import { MCP_BUSY_LINK_CALLS_A_DAY } from '../../../shared/rules/limits';

/** The hourly check's cron, as in wrangler.jsonc (busyLinks.test.ts holds the two together). */
export const BUSY_LINKS_CRON = '47 * * * *';
/** Where the alert is filed: the manager's queue, for Claude to look at. */
export const BUSY_LINK_ISSUE = { teamKey: 'CIV', project: 'Atlas', state: 'Todo', labels: ['Claude'] } as const;

/** Each link's calls since a time, counted through the (tester, at) index, so only that day's rows are read. */
export const BUSY_LINKS_SQL = 'SELECT name, calls FROM (SELECT t.name, (SELECT COUNT(*) FROM calls c WHERE c.tester = t.name AND c.at >= ?) AS calls FROM testers t WHERE t.revoked_at IS NULL) WHERE calls > ?';
export const busyLinkTitle = (link: string, day: string) => `MCP link "${link}" passed ${countText(MCP_BUSY_LINK_CALLS_A_DAY)} calls in a day (${day})`;

/**
 * CIV-7286: Internal links have no daily limit, so a loop or a leaked link could run unseen. Once an hour, each link past
 * MCP_BUSY_LINK_CALLS_A_DAY calls since midnight UTC gets one Linear item, and no second one that day, even once it's closed.
 * Returns how many were filed.
 */
export async function reportBusyLinks(db: D1Database, client: LinearClient, now: Date): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  const { results } = await db.prepare(BUSY_LINKS_SQL).bind(`${day}T00:00:00.000Z`, MCP_BUSY_LINK_CALLS_A_DAY).all<{ name: string; calls: number }>();
  let filed = 0;
  for (const link of results) {
    const title = busyLinkTitle(link.name, day);
    const seen = await client.query<{ issues: { nodes: { id: string }[] } }>(
      'query($title: String!, $team: String!) { issues(first: 1, filter: { title: { eq: $title }, team: { key: { eq: $team } } }) { nodes { id } } }',
      { title, team: BUSY_LINK_ISSUE.teamKey },
    );
    if (seen.issues.nodes.length) continue;
    await client.createIssue({ ...BUSY_LINK_ISSUE, labels: [...BUSY_LINK_ISSUE.labels], title, description: [
      `The link "${link.name}" has made ${countText(link.calls)} calls since midnight UTC. Normal use, test rounds included, stays under ${countText(MCP_BUSY_LINK_CALLS_A_DAY)} (CIV-7286).`,
      '',
      'Look at its calls on the MCP page. If it is a loop or a leaked link, stop the loop, or give the link a daily limit or revoke it there.',
    ].join('\n') });
    filed++;
  }
  return filed;
}

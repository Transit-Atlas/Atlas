/**
 * CIV-5502 (Ryan, 2026-12-13: "multiselect drop down? like "include" or smth with "Internal" "Automation" and "External" or
 * smth? idk", then "YEs" to the plan): which calls the MCP Analytics page counts. The three are tags, not one group each
 * (the manager, after Ryan's "is this not internal technically" on the planner sim: a link can be Internal and Automated):
 * - External: testers' and agencies' links (a link of kind tester or agency).
 * - Internal: ours (an Internal link; every call to the local server; every test round).
 * - Automation: run by a script or job (a link ticked Automated on /internal/mcp, the local server's check clients, and test
 *   rounds asked through the Claude API).
 * A link's kind gives External or Internal; its Automated tick adds Automation. A call counts when any of its tags is
 * picked, and once however many are. No link is named here: the kind and the tick are set on the page.
 */
import { MCP_LINK_KIND_KEPT } from './mcpLinks.ts';
import { trafficGroupOfLinkKind } from './trafficGroup.ts';
import type { McpTestTally } from './mcpTestTally';
import type { McpUsageDay } from './mcpTesters';

/** The dropdown's order. */
export const MCP_INCLUDES = ['external', 'internal', 'automation'] as const;
export type McpInclude = typeof MCP_INCLUDES[number];
/** Ryan's plan: External is ticked by default. */
export const MCP_INCLUDE_DEFAULT: readonly McpInclude[] = ['external'];
/** A call's tags as one key, in MCP_INCLUDES order, joined by commas ("internal,automation"). */
export type McpTagsKey = string;

/** A tag set's key. */
export const tagsKey = (tags: readonly McpInclude[]): McpTagsKey => MCP_INCLUDES.filter(t => tags.includes(t)).join(',');
/** A key's tags; unknown words are dropped. */
export const tagsOf = (key: McpTagsKey): McpInclude[] => MCP_INCLUDES.filter(t => key.split(',').includes(t));

/** A hosted link's tags, from its kind and its Automated tick (D1 stores the tick as 0 or 1). */
export function tagsOfLink(kind: string | null | undefined, automated: boolean | number | null | undefined): McpTagsKey {
  return tagsKey([trafficGroupOfLinkKind(kind), ...(automated === true || automated === 1 ? ['automation' as const] : [])]);
}

/**
 * The same rule in SQL, for the hosted server's queries: `t` is the testers row joined to the call. A call whose link was
 * deleted has no row, so it counts as External, the default kind's tag.
 */
export const TAGS_SQL = `(CASE WHEN t.kind = '${MCP_LINK_KIND_KEPT}' THEN 'internal' ELSE 'external' END || CASE WHEN t.automated = 1 THEN ',automation' ELSE '' END)`;

// The local server's and the test rounds' tags are in mcpTestTally.ts (tagsOfLocalClient, tagsOfTallyApp), beside the
// client and app lists they read, so the hosted server never bundles the tally.

/** Whether a row is counted: any of its tags picked. Rows from a server that doesn't send tags yet (before the daily deploy) always are. */
export const included = (picked: readonly McpInclude[], tags: McpTagsKey | null | undefined): boolean => tags == null || tagsOf(tags).some(t => picked.includes(t));

/**
 * The usage chart's days for the tags picked: the days of every tag set with a picked tag, added up day by day, so a call
 * with two picked tags counts once. A server that doesn't send tags yet gives every link's days.
 */
export function usageDaysFor(usage: { days: McpUsageDay[]; byTags?: Record<McpTagsKey, McpUsageDay[]> }, picked: readonly McpInclude[]): McpUsageDay[] {
  const parts = usage.byTags;
  if (!parts) return usage.days;
  const kept = Object.entries(parts).filter(([key]) => included(picked, key)).map(([, days]) => days);
  return usage.days.map(d => {
    const sum = { date: d.date, calls: 0, questions: 0 };
    for (const days of kept) {
      const day = days.find(x => x.date === d.date);
      if (day) { sum.calls += day.calls; sum.questions += day.questions; }
    }
    return sum;
  });
}

/**
 * The test results for the tags picked. Every round is Internal, and Claude API rounds are Automation too: every round
 * with Internal picked, only the Automation rounds with Automation picked and Internal not, and null with External alone
 * (no round is External). A tally built before the split gives every round.
 */
export function tallyFor(tally: McpTestTally, picked: readonly McpInclude[]): Omit<McpTestTally, 'automation'> | null {
  if (picked.includes('internal')) return tally;
  if (picked.includes('automation')) return tally.automation ?? tally;
  return null;
}

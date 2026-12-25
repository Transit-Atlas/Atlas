/**
 * CIV-7185 part 1 (Ryan, 2026-12-24, picked 1 on CIV-7180: new Atlas bugs go only in Linear): find-rule's copy of the
 * titles of every Linear bug, open and closed, with each one's CIV number and status, in
 * ~/.cache/atlas-find-rule/linear-bugs.json. Read with the same read-only key as Ryan's answers (findRuleLinear.ts).
 *
 * This copy is where a chat sees whether a bug is already filed, so a run waits for the refresh (about 2 seconds)
 * instead of leaving it to the background, and says so when the refresh fails.
 */
import { type LinearBug, linearBugsFile } from './findRule';
import { type RefreshOptions, refreshCopy } from './findRuleFresh';
import { keychainKey, LINEAR_API } from './findRuleLinear';

const TIMEOUT_MS = 15_000;
const PAGES = 60;

const QUERY = `query Bugs($after: String) { issues(first: 250, after: $after, includeArchived: true, filter: { team: { key: { eq: "CIV" } }, labels: { name: { eq: "Bug" } } }) {
  nodes { identifier title state { name } } pageInfo { hasNextPage endCursor } } }`;

interface Page { nodes: Array<{ identifier: string; title: string; state: { name: string } }>; pageInfo: { hasNextPage: boolean; endCursor: string | null } }

/** Every item with the Bug label, in every status. Throws rather than return part of the list. */
export async function fetchLinearBugs(key: string, fetchImpl: typeof fetch = fetch): Promise<LinearBug[]> {
  const out: LinearBug[] = [];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let after: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const res = await fetchImpl(LINEAR_API, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: QUERY, variables: { after } }) });
    if (!res.ok) throw new Error(`Linear answered ${res.status}`);
    const issues = (await res.json() as { data?: { issues: Page } }).data?.issues;
    if (!issues) throw new Error('Linear gave no bugs');
    out.push(...issues.nodes.map(n => ({ identifier: n.identifier, title: n.title, state: n.state.name })));
    if (!issues.pageInfo.hasNextPage) {
      if (!out.length) throw new Error('Linear gave no bugs');
      return out;
    }
    after = issues.pageInfo.endCursor;
  }
  throw new Error(`Linear has more than ${PAGES} pages of bugs`);
}

/** Refreshes the copy (refreshCopy says when, and what it returns). The whole list each time: about 2 seconds. */
export function refreshLinearBugs({ home, key = keychainKey, fetchImpl = fetch, ...options }: RefreshOptions & { home?: string; key?: () => string | null; fetchImpl?: typeof fetch } = {}): Promise<string | null> {
  return refreshCopy(linearBugsFile(home), 'Linear bugs', async () => {
    const k = key();
    if (!k) throw new Error('no Linear key in the keychain');
    return JSON.stringify(await fetchLinearBugs(k, fetchImpl));
  }, options);
}

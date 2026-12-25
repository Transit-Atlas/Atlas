/**
 * CIV-7185 part 1 (Ryan, 2026-12-24, picked 1 on CIV-7180: new Atlas bugs go only in Linear): find-rule's copy of the
 * titles of every Linear bug, open and closed, with each one's CIV number and status, in
 * ~/.cache/atlas-find-rule/linear-bugs.json. Read with the same read-only key as Ryan's answers (findRuleLinear.ts).
 *
 * This copy is where a chat sees whether a bug is already filed, so a run waits for the refresh (about 2 seconds)
 * instead of leaving it to the background, and says so when the refresh fails.
 */
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { type LinearBug, linearBugsFile } from './findRule';
import { keychainKey, LINEAR_API } from './findRuleLinear';

const MAX_AGE_MS = 15 * 60 * 1000;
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

/**
 * Refreshes the copy when it is missing or over 15 minutes old. Returns null when the copy is current, or the line to print
 * when it couldn't be: why, and how old the titles are that get searched instead.
 */
export async function refreshLinearBugs({ home = homedir(), now = Date.now(), key = keychainKey, fetchImpl = fetch }: { home?: string; now?: number; key?: () => string | null; fetchImpl?: typeof fetch } = {}): Promise<string | null> {
  const file = linearBugsFile(home);
  const mtime = existsSync(file) ? statSync(file).mtimeMs : null;
  if (mtime != null && now - mtime <= MAX_AGE_MS) return null;
  try {
    const k = key();
    if (!k) throw new Error('no Linear key in the keychain');
    const bugs = await fetchLinearBugs(k, fetchImpl);
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(bugs));
    renameSync(tmp, file);
    return null;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return mtime == null
      ? `WARNING: Linear bugs were NOT searched. The refresh failed (${why}) and there is no saved copy.`
      : `WARNING: the refresh of Linear bugs failed (${why}). Bugs filed or closed since ${new Date(mtime).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' })} are missing or out of date below.`;
  }
}

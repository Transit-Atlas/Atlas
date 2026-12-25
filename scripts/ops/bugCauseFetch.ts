/**
 * CIV-7185: every bug changed since the Cause: line began, open and closed, from GitHub and Linear, fetched fresh each
 * time. A line can only be on a bug edited since then, so older ones needn't be read. A bug in both trackers comes once.
 */
import { existsSync, readFileSync } from 'node:fs';
import { githubIssueRefs, ISSUES_REPO } from '../agents/lib/github';
import { atlasInternalDir } from '../lib/atlasInternal';
import { type CauseBug, parseCauseLines, parseSorted, type SortedBug } from './bugCause';
import { gh, type Gh, type GithubBug, githubIssuesSince, reason } from './findRuleFresh';
import { keychainKey, LINEAR_API } from './findRuleLinear';
import { ALARM_MARKER } from './oneIssue';

/** The day the first Cause: lines could be written. */
const LINES_SINCE = '2026-12-24T00:00:00Z';
const TIMEOUT_MS = 60_000;
const PAGES = 100;

// Every Linear bug, and any item carrying the line even if its Bug label was forgotten.
const QUERY = `query Causes($after: String, $since: DateTimeOrDuration!) { issues(first: 100, after: $after, includeArchived: true, filter: { team: { key: { eq: "CIV" } }, updatedAt: { gte: $since },
  or: [{ labels: { name: { eq: "Bug" } } }, { description: { containsIgnoreCase: "Cause:" } }] }) {
  nodes { identifier title description createdAt completedAt canceledAt state { type } labels { nodes { name } } attachments { nodes { url } } } pageInfo { hasNextPage endCursor } } }`;

interface LinearNode {
  identifier: string; title: string; description: string | null; createdAt: string; completedAt: string | null; canceledAt: string | null;
  state: { type: string }; labels: { nodes: { name: string }[] }; attachments: { nodes: { url: string }[] };
}
type FoundBug = CauseBug & { twin: number | null };

async function linearNodes(key: string, fetchImpl: typeof fetch): Promise<LinearNode[]> {
  const out: LinearNode[] = [];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let after: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const res = await fetchImpl(LINEAR_API, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: QUERY, variables: { after, since: LINES_SINCE } }) });
    if (!res.ok) throw new Error(`Linear answered ${res.status}`);
    const issues = (await res.json() as { data?: { issues: { nodes: LinearNode[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } }).data?.issues;
    if (!issues) throw new Error('Linear gave no bugs');
    out.push(...issues.nodes);
    if (!issues.pageInfo.hasNextPage) return out;
    after = issues.pageInfo.endCursor;
  }
  throw new Error(`Linear has more than ${PAGES} pages of bugs`);
}

/** The GitHub issue a Linear bug mirrors: the one attached to it, else the only one its description names. */
function twinOf(n: LinearNode): number | null {
  const linked = n.attachments.nodes.flatMap(a => a.url.includes(`/${ISSUES_REPO}/issues/`) ? githubIssueRefs(a.url) : []);
  if (linked.length) return linked[0];
  const named = [...new Set([...(n.description ?? '').matchAll(new RegExp(`${ISSUES_REPO}(?:#|/issues/)(\\d+)`, 'g'))].map(m => Number(m[1])))];
  return named.length === 1 ? named[0] : null;
}

function fromLinear(n: LinearNode): FoundBug | null {
  const lines = parseCauseLines(n.description);
  // An item found only by the words "Cause:" counts as a bug when it carries the line itself.
  if (!lines.cause && !n.labels.nodes.some(l => l.name === 'Bug')) return null;
  const status = n.state.type === 'completed' ? 'fixed' : n.state.type === 'canceled' ? 'not planned' : n.state.type === 'duplicate' ? 'duplicate' : 'open';
  return { id: n.identifier, title: n.title, status, created: n.createdAt, closed: n.completedAt ?? n.canceledAt, ...lines, twin: twinOf(n) };
}

function fromGithub(i: GithubBug): CauseBug {
  const status = i.state === 'open' ? 'open' : i.state_reason === 'not_planned' ? 'not planned' : i.state_reason === 'duplicate' ? 'duplicate' : 'fixed';
  return { id: `#${i.number}`, title: i.title, status, created: i.created_at, closed: i.closed_at, ...parseCauseLines(i.body) };
}

/** One bug from its two copies: the earlier filing date, and whichever copy has the traced cause or the scope. */
function joined(g: CauseBug, l: CauseBug): CauseBug {
  const cause = l.cause?.traced ? l.cause : g.cause?.traced ? g.cause : l.cause ?? g.cause;
  // Closed in one tracker is closed: the other catches up later.
  const base = g.status === 'open' ? l : l.status === 'open' ? g : l;
  return { ...base, id: `${g.id} / ${l.id}`, title: l.title, created: g.created < l.created ? g.created : l.created, cause, scope: l.scope ?? g.scope };
}

/** Each bug once. */
function mergeBugs(github: readonly CauseBug[], linear: readonly FoundBug[]): CauseBug[] {
  const left = new Map(github.map(b => [b.id, b]));
  const out = linear.map(({ twin, ...bug }) => {
    const g = twin == null ? undefined : left.get(`#${twin}`);
    if (!g) return bug;
    left.delete(g.id);
    return joined(g, bug);
  });
  return [...out, ...left.values()];
}

/** The bugs, and one line for each tracker that couldn't be read. */
export async function fetchCauseBugs({ run = gh, key = keychainKey, fetchImpl = fetch }: { run?: Gh; key?: () => string | null; fetchImpl?: typeof fetch } = {}): Promise<{ bugs: CauseBug[]; failures: string[] }> {
  const failures: string[] = [];
  const [github, linear] = await Promise.all([
    githubIssuesSince(LINES_SINCE, run).then(list => list.filter(i => !ALARM_MARKER.test(i.body ?? '')).map(fromGithub)).catch((e: unknown) => { failures.push(`couldn't check GitHub (${reason(e)})`); return []; }),
    (async () => {
      const k = key();
      if (!k) throw new Error('no Linear key in the keychain');
      return (await linearNodes(k, fetchImpl)).map(fromLinear).filter(b => b != null);
    })().catch((e: unknown) => { failures.push(`couldn't check Linear (${reason(e)})`); return [] as FoundBug[]; }),
  ]);
  return { bugs: mergeBugs(github, linear), failures };
}

/** The bugs CIV-7183 sorted from their titles: "<#1234 or CIV-1234><tab><group>" a line. None when the file isn't there. */
export function sortedBugs(home?: string): SortedBug[] {
  const file = `${atlasInternalDir(home)}/docs/engineering/bug-causes-sorted.tsv`;
  return existsSync(file) ? parseSorted(readFileSync(file, 'utf8')) : [];
}

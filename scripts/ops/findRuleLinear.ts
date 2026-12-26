/**
 * CIV-4412 (a) (Ryan, 2026-12-07, picked 1: a read-only Linear key): find-rule's copy of the Linear comments that record
 * Ryan's answers ("Ryan picked", replies to "For Ryan to look at", his quoted words), in
 * ~/.cache/atlas-find-rule/linear-answers.json. All of them the first time, then only the comments changed since
 * (CIV-7185); a comment deleted in Linear stays in the copy.
 *
 * The key is read from the macOS keychain at run time (service atlas-find-rule-linear) and goes only into the request's
 * Authorization header: never argv, logs or files.
 */
import { execFileSync } from 'node:child_process';
import { type LinearAnswer, linearAnswersFile } from './findRule';
import { type RefreshOptions, refreshCopy } from './findRuleFresh';

const KEYCHAIN_SERVICE = 'atlas-find-rule-linear';
export const LINEAR_API = 'https://api.linear.app/graphql';
const PAGES = 100;
const TIMEOUT_MS = 180_000;

/** A comment that records Ryan's answer or words. */
export const ANSWER_RE = /Ryan(?:'s)? (?:picked|answered|chose|said|replied|confirmed|approved|OK'?d)|For Ryan to look at|Ryan[,:]? ["“]|Ryan,? \d{4}-\d\d-\d\d|Ryan \(\d{4}-\d\d-\d\d/i;

export interface LinearComment { id: string; body: string; createdAt: string; issue: { identifier: string; title: string } | null }

/** The key from the keychain, or null where there is none (another Mac, a test). Its value is never printed. */
export function keychainKey(): string | null {
  // CIV-5841: the hourly cloud check passes its own key (GitHub secret LINEAR_API_KEY_DECISION_CHECK) in the environment.
  if (process.env.DECISION_CHECK_LINEAR_KEY) return process.env.DECISION_CHECK_LINEAR_KEY;
  try { return execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}

const QUERY = `query Answers($after: String, $since: DateTimeOrDuration!) { comments(first: 250, after: $after, orderBy: updatedAt, filter: { updatedAt: { gte: $since }, body: { containsIgnoreCase: "Ryan" } }) {
  nodes { id body createdAt issue { identifier title } } pageInfo { hasNextPage endCursor } } }`;

/** Every comment naming Ryan that changed since a time. Throws rather than return part of the list. */
async function fetchComments(key: string, since: string, fetchImpl: typeof fetch): Promise<LinearComment[]> {
  const out: LinearComment[] = [];
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let after: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const res = await fetchImpl(LINEAR_API, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: QUERY, variables: { after, since } }) });
    if (!res.ok) throw new Error(`Linear answered ${res.status}`);
    const json = await res.json() as { data?: { comments: { nodes: LinearComment[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } };
    const c = json.data?.comments;
    if (!c) throw new Error('Linear gave no comments');
    out.push(...c.nodes);
    if (!c.pageInfo.hasNextPage) return out;
    after = c.pageInfo.endCursor;
  }
  throw new Error(`Linear has more than ${PAGES} pages of comments`);
}

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** The copy with these comments in it, newest first: an answer replaces its older self, or goes if it is no longer one. */
function mergeAnswers(old: readonly LinearAnswer[], comments: readonly LinearComment[]): LinearAnswer[] {
  const byId = new Map(old.map(a => [a.id, a]));
  for (const c of comments) {
    byId.delete(c.id);
    if (c.issue && ANSWER_RE.test(c.body)) byId.set(c.id, { id: c.id, createdAt: c.createdAt, text: `- ${c.issue.identifier} (${c.createdAt.slice(0, 10)}, ${oneLine(c.issue.title)}): ${oneLine(c.body).slice(0, 600)}` });
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Refreshes the copy (refreshCopy says when, and what it returns). */
export function refreshLinearAnswers({ home, key = keychainKey, fetchImpl = fetch, ...options }: RefreshOptions & { home?: string; key?: () => string | null; fetchImpl?: typeof fetch } = {}): Promise<string | null> {
  return refreshCopy(linearAnswersFile(home), "Ryan's Linear answers", async (old, since) => {
    const k = key();
    if (!k) throw new Error('no Linear key in the keychain');
    let kept: LinearAnswer[] | null = null;
    try { kept = old == null ? null : JSON.parse(old) as LinearAnswer[]; } catch { /* a damaged copy is fetched whole */ }
    const from = kept && since ? since : '2000-01-01T00:00:00Z';
    if (!kept) console.error("find-rule: fetching every one of Ryan's Linear answers. This happens once and takes about a minute.");
    const answers = mergeAnswers(kept ?? [], await fetchComments(k, from, fetchImpl));
    // One answer a line, so a result's file:line leads to it.
    return `[${answers.map(a => JSON.stringify(a)).join(',\n')}]`;
  }, options);
}

/**
 * CIV-4412 (a) (Ryan, 2026-12-07, picked 1: a read-only Linear key): find-rule's copy of the Linear comments that record
 * Ryan's answers ("Ryan picked", replies to "For Ryan to look at", his quoted words), one line each, in
 * ~/.cache/atlas-find-rule/linear-answers.md, which loadChunks already reads. Refreshed like the GitHub titles: when the
 * copy is over a day old, a run starts a background refresh and reads the copy it has.
 *
 * The key is read from the macOS keychain at run time (service atlas-find-rule-linear) and goes only into the request's
 * Authorization header: never argv, logs or files.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIND_RULE_CACHE, issuesStale } from './findRule';

export const LINEAR_FILE = join(FIND_RULE_CACHE, 'linear-answers.md');
export const KEYCHAIN_SERVICE = 'atlas-find-rule-linear';
export const LINEAR_API = 'https://api.linear.app/graphql';
const PAGES = 40;

/** A comment that records Ryan's answer or words. */
export const ANSWER_RE = /Ryan(?:'s)? (?:picked|answered|chose|said|replied|confirmed|approved|OK'?d)|For Ryan to look at|Ryan[,:]? ["“]|Ryan,? \d{4}-\d\d-\d\d|Ryan \(\d{4}-\d\d-\d\d/i;

export interface LinearComment { body: string; createdAt: string; issue: { identifier: string; title: string } | null }

/** The key from the keychain, or null where there is none (another Mac, a test). Its value is never printed. */
export function keychainKey(): string | null {
  // CIV-5841: the hourly cloud check passes its own key (GitHub secret LINEAR_API_KEY_DECISION_CHECK) in the environment.
  if (process.env.DECISION_CHECK_LINEAR_KEY) return process.env.DECISION_CHECK_LINEAR_KEY;
  try { return execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
}

const QUERY = `query Answers($after: String) { comments(first: 100, after: $after, orderBy: updatedAt, filter: { body: { containsIgnoreCase: "Ryan" } }) {
  nodes { body createdAt issue { identifier title } } pageInfo { hasNextPage endCursor } } }`;

/** Every comment naming Ryan (newest first, up to PAGES pages), through the given fetch. */
export async function fetchComments(key: string, fetchImpl: typeof fetch = fetch): Promise<LinearComment[]> {
  const out: LinearComment[] = [];
  let after: string | null = null;
  for (let page = 0; page < PAGES; page++) {
    const res = await fetchImpl(LINEAR_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: QUERY, variables: { after } }) });
    if (!res.ok) throw new Error(`Linear answered ${res.status}`);
    const json = await res.json() as { data?: { comments: { nodes: LinearComment[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } };
    const c = json.data?.comments;
    if (!c) throw new Error('Linear gave no comments');
    out.push(...c.nodes);
    if (!c.pageInfo.hasNextPage) break;
    after = c.pageInfo.endCursor;
  }
  return out;
}

/** The copy's text: one line per answer, "- CIV-123 (date, title): words", newest first. */
export function answersMarkdown(comments: readonly LinearComment[]): string {
  const lines = comments.filter(c => c.issue && ANSWER_RE.test(c.body))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(c => `- ${c.issue!.identifier} (${c.createdAt.slice(0, 10)}, ${c.issue!.title.replace(/\s+/g, ' ')}): ${c.body.replace(/\s+/g, ' ').trim().slice(0, 600)}`);
  return `# Ryan's answers in Linear comments (find-rule copy, CIV-4412)\n\n${lines.join('\n')}\n`;
}

/** Fetches and writes the copy whole, then moves it into place. */
export async function refreshLinearAnswers(key: string, fetchImpl: typeof fetch = fetch, file = LINEAR_FILE): Promise<number> {
  const comments = await fetchComments(key, fetchImpl);
  mkdirSync(FIND_RULE_CACHE, { recursive: true });
  const text = answersMarkdown(comments);
  writeFileSync(`${file}.tmp`, text);
  renameSync(`${file}.tmp`, file);
  return text.split('\n').filter(l => l.startsWith('- ')).length;
}

/** When the copy is missing or over a day old and a key is in the keychain, refreshes it in a background process. */
export function refreshLinearIfStale(now = Date.now()): boolean {
  const mtime = existsSync(LINEAR_FILE) ? statSync(LINEAR_FILE).mtimeMs : null;
  if (!issuesStale(mtime, now)) return false;
  spawn(process.execPath, [...process.execArgv, join(import.meta.dirname, 'find-rule-linear.ts')], { detached: true, stdio: 'ignore' }).unref();
  return true;
}

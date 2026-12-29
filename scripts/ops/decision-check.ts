/**
 * CIV-5841: how a question gets to Ryan. `npm run -s decision-check -- --waiting` prints Questions' queue: every CIV item in
 * Waiting on Ryan, in the order to ask, each with the question, what was said since, and the settled rules, decisions and past
 * answers that match it (decisionCheck.ts). `npm run -s decision-check -- CIV-1234 [CIV-…]` does the same for the items named,
 * for a chat that asks Ryan in its own window. Every run checks again. If the check can't run it says why and prints no question.
 *
 * Reads Linear with find-rule's read-only key (keychain service atlas-find-rule-linear; never printed). Posts nothing.
 */
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { atlasInternalDir } from '../lib/atlasInternal';
import { loadChunks } from './findRule';
import { reason } from './findRuleFresh';
import { keychainKey, LINEAR_API, refreshLinearAnswers } from './findRuleLinear';
import { type Comment, checkedQuestions, printable, type QueueItem, whatIsAsked } from './decisionCheck';

const args = process.argv.slice(2);
const waiting = args.includes('--waiting');
const ids = [...new Set(args.filter(a => /^CIV-\d+$/i.test(a)).map(a => a.toUpperCase()))];
if (!waiting && !ids.length) { console.log('Usage: npm run -s decision-check -- --waiting | CIV-1234 [CIV-…]'); process.exit(1); }

const FIELDS = `identifier title description priority createdAt labels(first: 20) { nodes { name } } parent { title } comments(first: 50, orderBy: createdAt) { nodes { body createdAt } }
  relations(first: 30) { nodes { relatedIssue { title } } } inverseRelations(first: 30) { nodes { issue { title } } }`;
interface Raw { identifier: string; title: string; description: string | null; priority: number; createdAt: string; labels: { nodes: { name: string }[] }; parent: { title: string } | null;
  comments: { nodes: Comment[] }; relations: { nodes: { relatedIssue: { title: string } }[] }; inverseRelations: { nodes: { issue: { title: string } }[] } }
interface Page { issues: { nodes: Raw[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } }

async function linear<T>(query: string): Promise<T> {
  const key = keychainKey();
  if (!key) throw new Error('there is no read-only Linear key in the keychain (service atlas-find-rule-linear)');
  const res = await fetch(LINEAR_API, { method: 'POST', signal: AbortSignal.timeout(60_000), headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query }) });
  const json = await res.json().catch(() => null) as { data?: T; errors?: { message: string }[] } | null;
  if (!res.ok || !json?.data || json.errors?.length) throw new Error(`Linear answered ${res.status}${json?.errors?.[0] ? `: ${json.errors[0].message}` : ''}`);
  return json.data;
}

const toItem = (r: Raw): QueueItem => ({
  identifier: r.identifier, title: r.title, description: r.description ?? '', priority: r.priority, createdAt: r.createdAt,
  labels: r.labels.nodes.map(l => l.name), asked: whatIsAsked(r.comments.nodes),
  linkedTitles: [...(r.parent ? [r.parent.title] : []), ...r.relations.nodes.map(n => n.relatedIssue.title), ...r.inverseRelations.nodes.map(n => n.issue.title)],
});

async function items(): Promise<QueueItem[]> {
  const found = new Map<string, Raw>();
  if (ids.length) {
    const data = await linear<Record<string, Raw>>(`query { ${ids.map((id, i) => `i${i}: issue(id: "${id}") { ${FIELDS} }`).join('\n')} }`);
    for (const r of Object.values(data)) found.set(r.identifier, r);
  }
  for (let after: string | null = null, more = waiting; more;) {
    const { issues }: Page = await linear<Page>(`query { issues(first: 25${after ? `, after: ${JSON.stringify(after)}` : ''}, filter: { team: { key: { eq: "CIV" } }, state: { name: { eq: "Waiting on Ryan" } } }) { nodes { ${FIELDS} } pageInfo { hasNextPage endCursor } } }`);
    for (const r of issues.nodes) found.set(r.identifier, r);
    after = issues.pageInfo.endCursor;
    more = issues.pageInfo.hasNextPage;
  }
  return [...found.values()].map(toItem);
}

/** Brings the Atlas-Internal clone, which holds the decision log, up to GitHub's main. */
async function refreshLog(): Promise<string | null> {
  const dir = atlasInternalDir();
  const git = async (...a: string[]) => (await promisify(execFile)('git', ['-C', dir, ...a], { timeout: 60_000 })).stdout.trim();
  try {
    await git('fetch', '-q', 'origin', 'main');
    if (await git('rev-list', '--count', 'HEAD..origin/main') !== '0') await git('merge', '-q', '--ff-only', 'origin/main');
    return null;
  } catch (e) {
    return `the decision log in ${dir} could not be brought up to date: ${reason(e)}`;
  }
}

const answer = await checkedQuestions({ items, refreshAnswers: () => refreshLinearAnswers({ maxAgeMs: 0 }), refreshLog, chunks: () => loadChunks(resolve(import.meta.dirname, '../..')) });
if ('refused' in answer) {
  console.log(`NO QUESTIONS SHOWN: the past-decision check could not run (${answer.refused}). Ask Ryan nothing until it does.`);
  process.exit(2);
}
console.log(answer.blocks.length ? printable(answer.blocks) : 'No CIV item is Waiting on Ryan.');

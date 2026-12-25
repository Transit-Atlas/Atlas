import { readFileSync } from 'node:fs';
import type { AskItem, AskRecord } from './askCheck';
import { keychainKey } from './findRuleLinear';

/** CIV-6029: what ask-check and the merge read from Linear. Read only; the key stays in the request's header. */
const API = 'https://api.linear.app/graphql';

async function query<T>(text: string, variables: Record<string, unknown>): Promise<T> {
  const key = keychainKey();
  if (!key) throw new Error('No Linear key in the keychain, so the item can\'t be read.');
  const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key }, body: JSON.stringify({ query: text, variables }) });
  const json = res.ok ? await res.json() as { data?: T } : {};
  if (!json.data) throw new Error(`Linear answered ${res.status} with no data`);
  return json.data;
}

/** The item with every comment. Tests name a file instead. */
export async function readItem(id: string): Promise<AskItem> {
  const file = process.env.ASK_CHECK_ITEM_FILE;
  if (file) return JSON.parse(readFileSync(file, 'utf8')) as AskItem;
  const comments: AskItem['comments'] = [];
  for (let after: string | null = null; ;) {
    const { issue } = await query<{ issue: { title: string; description: string | null; comments: { nodes: AskItem['comments']; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } }>(
      'query Ask($id: String!, $after: String) { issue(id: $id) { title description comments(first: 100, after: $after) { nodes { body createdAt } pageInfo { hasNextPage endCursor } } } }', { id, after });
    comments.push(...issue.comments.nodes);
    if (!issue.comments.pageInfo.hasNextPage) return { id, title: issue.title, description: issue.description ?? '', comments };
    after = issue.comments.pageInfo.endCursor;
  }
}

/** For the items the records' differences point to: open, closed, or null when it can't be read. Tests name a file instead. */
export async function openStates(records: ReadonlyArray<Pick<AskRecord, 'differences'>>): Promise<(id: string) => boolean | null> {
  const ids = [...new Set(records.flatMap(r => r.differences.flatMap(d => d.outcome && 'open' in d.outcome ? [d.outcome.open] : [])))];
  const file = process.env.ASK_CHECK_STATES_FILE;
  if (file) { const known = JSON.parse(readFileSync(file, 'utf8')) as Record<string, boolean>; return id => known[id] ?? null; }
  const known = new Map<string, boolean>();
  for (const id of ids) {
    try {
      const { issue } = await query<{ issue: { state: { type: string } } }>('query State($id: String!) { issue(id: $id) { state { type } } }', { id });
      known.set(id, !['completed', 'canceled', 'duplicate'].includes(issue.state.type));
    } catch { /* left unknown: the gate says it couldn't be read */ }
  }
  return id => known.get(id) ?? null;
}

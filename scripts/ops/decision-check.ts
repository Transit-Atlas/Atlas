/**
 * CIV-5841: `npm run -s decision-check -- CIV-1234 [CIV-…]` or `npm run -s decision-check -- --waiting` (every CIV item
 * in Waiting on Ryan). For each item it prints the comment to post before asking Ryan: the settled rules, decisions and
 * recorded answers that match its title, options and linked items (decisionCheck.ts). Questions runs it on every pick
 * it prepares and posts the block on the item; the manager runs --waiting when items move to Waiting on Ryan.
 * Reads Linear with find-rule's read-only key (keychain service atlas-find-rule-linear; never printed). Posts nothing.
 */
import { resolve } from 'node:path';
import { loadChunks, refreshIssuesIfStale } from './findRule';
import { keychainKey, refreshLinearIfStale } from './findRuleLinear';
import { type CheckItem, checkComment, settledHits } from './decisionCheck';

const args = process.argv.slice(2);
const waiting = args.includes('--waiting');
const ids = args.filter(a => /^CIV-\d+$/i.test(a)).map(a => a.toUpperCase());
if (!waiting && !ids.length) { console.log('Usage: npm run -s decision-check -- CIV-1234 [CIV-…] | --waiting'); process.exit(1); }
const key = keychainKey();
if (!key) { console.log('No read-only Linear key in the keychain (service atlas-find-rule-linear): this check needs it.'); process.exit(2); }

const FIELDS = `identifier title description parent { title }
  relations { nodes { relatedIssue { title } } } inverseRelations { nodes { issue { title } } }`;
interface Raw { identifier: string; title: string; description: string | null; parent: { title: string } | null;
  relations: { nodes: { relatedIssue: { title: string } }[] }; inverseRelations: { nodes: { issue: { title: string } }[] } }

async function linear<T>(query: string): Promise<T> {
  const res = await fetch('https://api.linear.app/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: key! }, body: JSON.stringify({ query }) });
  if (!res.ok) throw new Error(`Linear answered ${res.status}`);
  const json = await res.json() as { data?: T; errors?: { message: string }[] };
  if (!json.data) throw new Error(json.errors?.[0]?.message ?? 'no data');
  return json.data;
}

const toItem = (r: Raw): CheckItem => ({
  identifier: r.identifier, title: r.title, description: r.description ?? '',
  linkedTitles: [...(r.parent ? [r.parent.title] : []), ...r.relations.nodes.map(n => n.relatedIssue.title), ...r.inverseRelations.nodes.map(n => n.issue.title)],
});

const raws: Raw[] = [];
if (ids.length) {
  const data = await linear<Record<string, Raw | null>>(`query { ${ids.map((id, i) => `i${i}: issue(id: "${id}") { ${FIELDS} }`).join('\n')} }`);
  raws.push(...Object.values(data).filter((r): r is Raw => !!r));
}
if (waiting) {
  const data = await linear<{ issues: { nodes: Raw[] } }>(`query { issues(first: 100, filter: { team: { key: { eq: "CIV" } }, state: { name: { eq: "Waiting on Ryan" } } }) { nodes { ${FIELDS} } } }`);
  raws.push(...data.issues.nodes);
}

refreshIssuesIfStale();
refreshLinearIfStale();
const chunks = loadChunks(resolve(import.meta.dirname, '../..'));
for (const r of raws) {
  const item = toItem(r);
  console.log(`===== ${item.identifier}: ${item.title}\n${checkComment(item, settledHits(chunks, item))}\n`);
}
if (!raws.length) console.log(waiting ? 'No CIV item is Waiting on Ryan.' : 'Linear found none of those items.');

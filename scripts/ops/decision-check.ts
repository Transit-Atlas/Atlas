/**
 * CIV-5841: `npm run -s decision-check -- CIV-1234 [CIV-…]` or `npm run -s decision-check -- --waiting` (every CIV item
 * in Waiting on Ryan). For each item it prints the comment to post before asking Ryan: the settled rules, decisions and
 * recorded answers that match its title, options and linked items (decisionCheck.ts). Questions runs it on every pick
 * it prepares and posts the block on the item; the manager runs --waiting when items move to Waiting on Ryan.
 * Reads Linear with find-rule's read-only key (keychain service atlas-find-rule-linear; never printed). Posts nothing.
 *
 * `--post` (the cloud job, decision-check.yml, off the schedule for now: CIV-6451): skips items that already carry a check and, with
 * DECISION_CHECK_POST=on, posts the block as a comment on each of the rest; otherwise prints what it would post.
 */
import { resolve } from 'node:path';
import { loadChunks } from './findRule';
import { refreshGithubTitles } from './findRuleFresh';
import { keychainKey, refreshLinearAnswers } from './findRuleLinear';
import { type CheckItem, CLOUD_NOTE, alreadyChecked, checkComment, settledHits } from './decisionCheck';

const args = process.argv.slice(2);
const waiting = args.includes('--waiting');
const post = args.includes('--post');
const live = post && process.env.DECISION_CHECK_POST === 'on';
const ids = args.filter(a => /^CIV-\d+$/i.test(a)).map(a => a.toUpperCase());
if (!waiting && !ids.length) { console.log('Usage: npm run -s decision-check -- CIV-1234 [CIV-…] | --waiting'); process.exit(1); }
const key = keychainKey();
if (!key) { console.log('No read-only Linear key in the keychain (service atlas-find-rule-linear): this check needs it.'); process.exit(2); }

const FIELDS = `id identifier title description parent { title } comments(first: 100) { nodes { body } }
  relations { nodes { relatedIssue { title } } } inverseRelations { nodes { issue { title } } }`;
interface Raw { id: string; comments: { nodes: { body: string }[] }; identifier: string; title: string; description: string | null; parent: { title: string } | null;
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

const [titlesWarning, answersWarning] = await Promise.all([refreshGithubTitles(), refreshLinearAnswers()]);
for (const w of [titlesWarning, answersWarning]) if (w) console.error(w);
// The cloud job posts what it finds: without Ryan's answers it would post a check that missed them.
if (post && answersWarning) process.exit(1);
const chunks = loadChunks(resolve(import.meta.dirname, '../..'));
for (const r of raws) {
  const item = toItem(r);
  const comment = checkComment(item, settledHits(chunks, item));
  if (!post) { console.log(`===== ${item.identifier}: ${item.title}\n${comment}\n`); continue; }
  if (alreadyChecked(r.comments.nodes.map(c => c.body))) { console.log(`${item.identifier}: already checked.`); continue; }
  const body = `${comment}\n\n${CLOUD_NOTE}`;
  if (!live) { console.log(`===== ${item.identifier} (would post; DECISION_CHECK_POST is not on)\n${body}\n`); continue; }
  await linear(`mutation { commentCreate(input: { issueId: ${JSON.stringify(r.id)}, body: ${JSON.stringify(body)} }) { success } }`);
  console.log(`${item.identifier}: posted.`);
}
if (!raws.length) console.log(waiting ? 'No CIV item is Waiting on Ryan.' : 'Linear found none of those items.');

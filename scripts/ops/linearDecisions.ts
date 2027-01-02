/**
 * CIV-8097 (Ryan, January 1, 2027: "Please ensure we are tracking who makes each decision. Me, Strategy, or another chat"): the one-off
 * decisions, which are written only on their Linear item, in a comment ending "Decided by: <who>". Lasting rules are in the decision log
 * (decidedBy.ts). Pure, but for the one read of Linear.
 */
import { type Decision, deciderKey, NOT_RECORDED } from './decidedBy';
import { fetchComments, keychainKey, type LinearComment } from './findRuleLinear';

export interface LinearDecision { id: string; date: string; title: string; by: string; said: string }

const NAMES = 'Ryan|Strategy|(?:the )?manager|(?:the )?[A-Z][\\w ]{1,20}? chat|Costs|Editorial|Questions|Marketing|Outreach|Admin2?|Data[23]?|Studio|Live|UX';
/** The line, however Linear kept it: a list item, bold or plain. A line that only talks about it has it mid-sentence or in quotes. */
const LINE = /^[\s>*-]*Decided by:\**\s*(.+)$/;
const WHO = new RegExp(`^(${NAMES})\\b`);
const torontoDay = (at: string): string => new Date(at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
/** Linear turns an item's ID into a link to it. */
const unlinked = (text: string): string => text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

/** Who a comment says decided: each name that starts a part of its last such line ("Ryan (the deletion); the manager (the rest)"). */
export function decidersIn(body: string): { by: string; said: string }[] {
  const said = unlinked(body.split('\n').flatMap(l => LINE.exec(l)?.[1] ?? []).at(-1) ?? '');
  if (!said || said.startsWith('<')) return [];
  const names = said.split(/;\s*/).flatMap(part => WHO.exec(part)?.[1] ?? []);
  return [...new Map((names.length ? names : [said.split(/[.,;(]/)[0].trim()]).map(by => [deciderKey(by), { by, said }])).values()];
}

export const linearDecisions = (comments: readonly LinearComment[]): LinearDecision[] =>
  comments.flatMap(c => c.issue ? decidersIn(c.body).map(d => ({ id: c.issue!.identifier, date: torontoDay(c.createdAt), title: c.issue!.title, ...d })) : []);

// A comment that opens with an answer ("Strategy (Jan 1): settled", "Ryan's answer: 1"), or a line that starts with who decided what.
const OPENS = /^\W*(?:Ryan|Strategy|The manager|Costs)(?:'s (?:answer|ruling|decision|pick)\b|\s*\([^)]*\)[^:\n]{0,40}:)/;
const DECIDES = /^\W*(?:Ryan|Strategy|The manager|Costs)\b(?:(?!\balready\b)[^.\n]){0,40}?\b(?:picked|approved|decided|settled|ruled|chose|allowed|agreed)\b/m;
/** The day every Linear comment that records a decision had to say who made it; older ones aren't held to it. */
export const LINEAR_DECIDED_FROM = '2027-01-01';
const LOG_LINK = /docs\/product\/decisions\/|\b20\d\d-\d\d\.md\b|\bdecision log\b/i;

/** The items whose comments read like a decision while none of them says who made it, links to the decision log, or has an entry there. */
export function itemsWithNoDecider(comments: readonly LinearComment[], logged: ReadonlySet<string>): string[] {
  const items = new Map<string, LinearComment[]>();
  for (const c of comments) if (c.issue) items.set(c.issue.identifier, [...items.get(c.issue.identifier) ?? [], c]);
  return [...items].filter(([id, all]) => !logged.has(id) && all.some(c => OPENS.test(c.body) || DECIDES.test(c.body))
    && !all.some(c => decidersIn(c.body).length || LOG_LINK.test(c.body))).map(([id]) => id).sort();
}

/** The week's lines for the manager's check-in: how many each decided, and what nobody is named for. */
export function weekCount(log: readonly (Decision & { file: string })[], comments: readonly LinearComment[], from: string, to: string): string[] {
  const inTime = <D extends { date: string }>(all: readonly D[]) => all.filter(d => d.date >= from && d.date <= to);
  const entries = inTime(log), linear = inTime(linearDecisions(comments));
  const names = new Map<string, { by: string; log: number; linear: number }>();
  const add = (by: string, where: 'log' | 'linear') => { const k = deciderKey(by), n = names.get(k) ?? { by, log: 0, linear: 0 }; n[where]++; names.set(k, n); };
  for (const d of entries) if (d.by && d.by !== NOT_RECORDED) add(d.by, 'log');
  for (const d of linear) add(d.by, 'linear');
  const unnamed = entries.filter(d => !d.by || d.by === NOT_RECORDED);
  const items = itemsWithNoDecider(comments.filter(c => { const day = torontoDay(c.createdAt); return day >= from && day >= LINEAR_DECIDED_FROM && day <= to; }), new Set(log.flatMap(d => d.items)));
  return [
    `Who decided, ${from} to ${to} (rules in the decision log + one-off decisions in Linear):`,
    ...[...names.values()].sort((a, b) => b.log + b.linear - a.log - a.linear).map(n => `  ${n.by}: ${n.log} + ${n.linear}`),
    `  Nobody named: ${unnamed.length} in the log${unnamed.length ? ` (${unnamed.map(d => `${d.file}:${d.line}`).join(', ')})` : ''}, and ${items.length} Linear items that read like a decision${items.length ? `: ${items.join(', ')}` : ''}`,
  ];
}

/** The Atlas team's comments made since a day: all of them, or only those with a "Decided by:" line. */
export async function commentsSince(from: string, onlyDecided: boolean, key = keychainKey, fetchImpl: typeof fetch = fetch): Promise<LinearComment[]> {
  const k = key();
  if (!k) throw new Error('no Linear key in the keychain');
  // From the evening before in UTC; the day itself is read in Toronto's time.
  return fetchComments(k, { createdAt: { gte: `${from}T00:00:00Z` }, issue: { team: { key: { eq: 'CIV' } } }, ...onlyDecided && { body: { contains: 'Decided by:' } } }, fetchImpl);
}

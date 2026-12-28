/**
 * CIV-5841 (Ryan, 2026-12-14, picked "Yes to 3": an automatic check against past decisions before any question reaches
 * him). Two near-repeats had reached him though already settled: CIV-4977 (the MCP page's name) and CIV-5239 (buses
 * needed at recorded running times). For an item about to go to Ryan, this runs find-rule on the item's title, each of
 * its options and its linked items' titles, and keeps the strongest settled sources: DECISIONS entries and topic rules,
 * Ryan's recorded answers in Linear comments, and Strategy verdicts under his "Strategy and Product decide" pick.
 * Since December 27 the check is part of the command that gives Questions its queue, so nobody has to remember it (Strategy).
 * Pure helpers; the Linear reads and printing are in decision-check.ts.
 */
import { type Chunk, type Hit, hitLine, search } from './findRule';

export interface CheckItem {
  identifier: string;
  title: string;
  description: string;
  /** Titles of the items it links to (related, blocked by, duplicate of, parent). */
  linkedTitles: string[];
  /** The question and what was said after it (whatIsAsked). */
  asked?: Asked;
}

/** Settled sources only: a past decision, a topic rule or Ryan's recorded answer. Docs, titles and notes don't settle. */
export const SETTLED_KINDS = new Set<Chunk['kind']>(['rules', 'decisions', 'linear']);

/** Option lines in a description: "1) …", "1. …", "- Option 2: …", "**1** …", and quoted picks. */
const OPTION_RE = /^\s*(?:[-*]\s*)?(?:\*\*)?(?:\(?\d\)|\d[.)]|Option \d+[:.)]?)(?:\*\*)?\s+(.{8,})$/i;

/** The first sentence ending in a question mark, without its markdown; null when there is none. */
const askedIn = (text: string): string | null => /([^.?!\n:]{8,300})\?/.exec(text.replace(/https?:\/\/\S+/g, '').replace(/[*_`#>]/g, ''))?.[1].trim().slice(0, 160) ?? null;

/** What to search: the title (without its CIV lead or a "Decide:" kind of prefix), the question asked, each option (up to its upside), each linked title. */
export function checkQueries(item: CheckItem): string[] {
  const clean = (s: string) => s.replace(/^(?:CIV-\d+:\s*)?(?:(?:Decide|Decision|Question|Ask Ryan|For Ryan)[:\s-]+)?/i, '').replace(/[*_`#>]/g, '').trim();
  const question = item.asked?.question?.body ?? '';
  const asked = [question, ...(item.asked?.notes ?? []).map(n => n.body)].map(askedIn).filter(q => q !== null);
  const options = `${item.description}\n${question}`.split('\n').map(l => l.match(OPTION_RE)?.[1]).filter((o): o is string => !!o).map(o => clean(o.split(/\b(?:Upside|Downside)s?:/i)[0]).slice(0, 160));
  return [...new Set([clean(item.title), ...asked, ...options, ...item.linkedTitles.map(clean)].filter(q => q.length >= 8))];
}

/** Whether a saved answer is only the question being asked now, or a note on it: that settles nothing. */
const isThisQuestion = (c: Chunk, item: CheckItem): boolean => c.kind === 'linear' && c.text.startsWith(`- ${item.identifier} (`)
  && [item.asked?.question, ...(item.asked?.notes ?? [])].some(said => said && c.text.includes(said.body.replace(/\s+/g, ' ').trim().slice(0, 120)));

/** Every query's settled hits, one per place (its best score), strongest first (an earlier answer on this same item counts too). */
export function settledHits(chunks: readonly Chunk[], item: CheckItem, limit = 6): Hit[] {
  const best = new Map<string, Hit>();
  // Only these are searched, so a doc or a note that shares the words can't push a settled answer off the list.
  const settled = chunks.filter(c => SETTLED_KINDS.has(c.kind) && !isThisQuestion(c, item));
  for (const q of checkQueries(item)) {
    for (const h of search(settled, q, 20)) {
      const key = `${h.file}:${h.line}`;
      if ((best.get(key)?.score ?? -1) < h.score) best.set(key, h);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

/** One hit for the comment: the file's name and line (not its full path), the Linear item an answer is on, its words. */
export function hitText(h: Hit): string {
  const where = `${h.file.split('/').pop()}:${h.line}`;
  const item = h.kind === 'linear' ? h.text.match(/^-?\s*(CIV-\d+)/)?.[1] : undefined;
  const words = hitLine({ ...h, file: '', line: 0 }, 220).replace(/^\s*\[\w+\]\s*/, '');
  return `${item ? `${item} ` : ''}${where} [${h.kind}]: ${words}`;
}

/** The comment Questions posts on the item before asking: the matches, or that none was found. */
export function checkComment(item: CheckItem, hits: Hit[]): string {
  const head = `${POSTED_MARK} for ${item.identifier}: read these before asking Ryan.`;
  if (!hits.length) return `${head}\n\nNo settled rule, decision or recorded answer matches. Searched: ${checkQueries(item).map(q => `"${q}"`).join(', ')}.\n${CHECK_END}`;
  return `${head}\n\n${hits.map(h => `- ${hitText(h)}`).join('\n')}\n\nIf one settles it, follow it and don't ask; if one is superseded or only close, say so when asking.\n${CHECK_END}`;
}

/** The line every check ends with. */
const CHECK_END = '(End of the check.)';

/** The line every check starts with, on the screen and once Questions has posted it on the item. */
export const POSTED_MARK = '**Past-decision check (CIV-5841, find-rule)**';

export interface Comment { body: string; createdAt: string }

/** A comment without the check, or the whole printed block, someone posted in it; empty when it held nothing else. */
function withoutCheck(body: string): string {
  if (/^\s*=====/.test(body)) return '';
  const [before, posted] = body.split(POSTED_MARK);
  return `${before}\n${posted?.split(CHECK_END)[1] ?? ''}`.trim();
}

/** Options 1 and 2, as "1. ", "1) " or "(1) ", at the start of a line or inside one; "step 1." alone is none. */
const OPTIONS = /(?:^|[\s*(])1[.)]\s[\s\S]*[\s*(]2[.)]\s/;
const FOR_RYAN = /^[*_\s]*For Ryan to look at/i;
const asks = (body: string): boolean => FOR_RYAN.test(body) || (OPTIONS.test(body) && body.includes('?'));

export interface Asked {
  /** The newest "For Ryan to look at" comment, else the newest with numbered options and a question; null when there is neither. */
  question: Comment | null;
  /** What was said after it, newest first: a note is often newer than the question it is about. With no question, only the newest. */
  notes: Comment[];
}

/** The question on an item, and the notes that came after it. */
export function whatIsAsked(comments: readonly Comment[]): Asked {
  const said = comments.map(c => ({ ...c, body: withoutCheck(c.body) })).filter(c => c.body).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const named = said.findIndex(c => FOR_RYAN.test(c.body));
  const at = named >= 0 ? named : said.findIndex(c => asks(c.body));
  return at < 0 ? { question: null, notes: said.slice(0, 1) } : { question: said[at], notes: said.slice(0, at) };
}

/** An item in the queue, with what Questions needs to pick and show it. */
export interface QueueItem extends CheckItem {
  /** Linear's number: 1 urgent to 4 low, 0 for none. */
  priority: number;
  createdAt: string;
  labels: string[];
  asked: Asked;
}

const PRIORITY = ['No priority', 'Urgent', 'High', 'Medium', 'Low'];

/** Highest priority first (none last), then the oldest item. */
export const inQueueOrder = (items: readonly QueueItem[]): QueueItem[] =>
  [...items].sort((a, b) => (a.priority || 9) - (b.priority || 9) || a.createdAt.localeCompare(b.createdAt));

const at = (c: Comment): string => `${c.createdAt.slice(0, 16).replace('T', ' ')} UTC`;
const cut = (text: string, length: number): string => text.length > length ? `${text.slice(0, length)}… (the rest is on the item)` : text;

/** One question with its check, as one text. The check comes first, so output cut short never leaves a question without one. */
export function questionBlock(item: QueueItem, hits: Hit[]): string {
  const chats = item.labels.filter(l => l.startsWith('Chat: ')).join(', ') || 'no Chat label';
  const { question, notes } = item.asked;
  const parts = [`===== ${item.identifier} · ${PRIORITY[item.priority] ?? PRIORITY[0]} · ${chats} · ${item.title}`, checkComment(item, hits)];
  if (question) parts.push(`THE QUESTION (${at(question)})\n${question.body}`);
  else parts.push(`NO COMMENT ASKS A QUESTION. The description:\n${cut(item.description.trim() || '(empty)', 1500)}`);
  for (const [i, n] of notes.entries()) parts.push(`${question ? 'SAID SINCE' : 'NEWEST COMMENT'} (${at(n)})\n${i === 0 || asks(n.body) ? n.body : cut(n.body, 600)}`);
  return `${parts.join('\n\n')}\n`;
}

/** The most a run prints: a chat's window cuts a longer output in the middle (at 30,000 characters). */
export const MAX_PRINTED = 24_000;

/** The blocks that fit, and the items left for a second run. */
export function printable(blocks: readonly { id: string; text: string }[]): string {
  let used = 0;
  const shown = blocks.filter((b, i) => (used += b.text.length + 1) <= MAX_PRINTED || i === 0);
  const left = blocks.slice(shown.length).map(b => b.id);
  const end = left.length ? `===== ${left.length} more, not shown because the output would be cut. Run: npm run -s decision-check -- ${left.join(' ')}` : `===== End: ${blocks.length} shown.`;
  return [...shown.map(b => b.text), end].join('\n');
}

/** What a run reads, handed in so a test can fail each part. */
export interface QueueSources {
  /** The items, from Linear. */
  items: () => Promise<QueueItem[]>;
  /** Bring the copy of Ryan's answers and the decision log up to date: null, or why it couldn't. */
  refreshAnswers: () => Promise<string | null>;
  refreshLog: () => Promise<string | null>;
  chunks: () => Chunk[];
}

/**
 * Every question with its check, in the order to ask them; or why there are none to show. A question is never shown
 * unchecked: if Linear, Ryan's answers or the decision log can't be read, none is (Strategy, 2026-12-27).
 */
export async function checkedQuestions(sources: QueueSources): Promise<{ blocks: { id: string; text: string }[] } | { refused: string }> {
  try {
    const [items, answers, log] = await Promise.all([sources.items(), sources.refreshAnswers(), sources.refreshLog()]);
    if (answers ?? log) return { refused: (answers ?? log)! };
    const settled = sources.chunks().filter(c => SETTLED_KINDS.has(c.kind));
    const missing = [...SETTLED_KINDS].filter(kind => !settled.some(c => c.kind === kind));
    if (missing.length) return { refused: `nothing was found to search for: ${missing.map(k => KIND_NAME[k]).join(', ')}` };
    return { blocks: inQueueOrder(items).map(item => ({ id: item.identifier, text: questionBlock(item, settledHits(settled, item)) })) };
  } catch (e) {
    return { refused: e instanceof Error ? e.message : String(e) };
  }
}

const KIND_NAME: Partial<Record<Chunk['kind'], string>> = { rules: 'the settled rules', decisions: 'the decision log', linear: "Ryan's answers in Linear" };

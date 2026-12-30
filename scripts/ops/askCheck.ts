/**
 * CIV-6029: the check record behind "Ready to Ship". CIV-5297 and CIV-5554 were passed although the reviewer had written
 * down what was missing from Ryan's ask. Now each difference needs an outcome before merge-ready.sh merges the branch:
 * Ryan's own words accepting it, an open Linear item, or proof that main already does it or that it was decided before
 * (CIV-7759, askCheckProof.ts). "It differs by context" is not one.
 *
 * ask-check.ts writes the record and the reviewer's brief from Linear; ask-check-gate.ts (run by merge-ready.sh) reads it.
 * Records live in the git folder every worktree shares (<git common dir>/ask-checks), never in a commit.
 */

import { decidedProblem, liveProblem, picturesDir, type DecidedOutcome, type LiveOutcome } from './askCheckProof';
import { readHisWords, ryanQuotes, SENTENCE_END, unquoted, WHY_OURS, type OtherQuote } from './ryanWords';
import { flat, readMissedWords } from './ryanWordsMissed';

export { ryanQuotes };

/** A difference is settled only by one of these. `option` goes with a bare pick ("1"): the words of what he picked. */
export type Outcome = { ryan: string; option?: string } | { open: string } | LiveOutcome | DecidedOutcome;
export interface Judged { words: string; from: string; /** The sentence that gives them as his (CIV-7687). */ sentence?: string; result: 'PASS' | 'FAIL' | null; saw: string; /** His later words that replace this ask. */ replacedBy?: string; /** With a bare pick as those words: the words of what he picked (CIV-6907). */ replacedByOption?: string; /** Another item his words are about, when the sentence they're in names it (CIV-7687). */ about?: string }
/** CIV-7687: a quote near Ryan's name that the script didn't take as his. `his` is the reviewer's answer where the text doesn't settle it. */
export interface NotTaken { words: string; from: string; sentence: string; why: string; his: boolean | null; because: string }
export interface Step { step: string; saw: string }
export interface Difference { what: string; outcome: Outcome | null }
export interface AskRecord {
  item: string; title: string; branch: string; commit: string; /** patchOf the visible change that was checked. */ patch: string; at: string;
  /** The item and its comments as read from Linear when the check started: where his words are looked up. */
  source: string;
  quotes: Judged[]; /** Absent on a record made before CIV-7687: every quote on that one has to be judged. */ notTaken?: NotTaken[]; steps: Step[]; differences: Difference[];
  /** The reviewer says so when there are none, so an empty list is never a forgotten one. */
  noDifferences: boolean;
  /** CIV-7709: 2 when the second list also holds words in the forms readMissedWords finds. A record made before that isn't held to them. */
  reads?: 2;
  /** Each time the record was moved to a new commit without a new look (ask-check --carry). */
  carried?: Array<{ from: string; to: string; at: string }>;
}

export interface AskItem { id: string; title: string; description: string; comments: Array<{ id?: string; body: string; createdAt: string; editedAt?: string | null }> }

/** What every check does, whatever the item (CIV-6027's causes: nobody clicked, one city, half the pages). */
export const STEPS = [
  'Put the change side by side with the screen Ryan pointed to, or the one his words name. List every difference, however small.',
  'Click or tap everything that can be clicked on both. Say what each one did.',
  'Look at the city in his screenshot and two others. Say which.',
  'Open each page the item names once as a first-time visitor (a fresh browser profile).',
] as const;

export const sourceText = (item: AskItem): string =>
  [item.title, item.description, ...[...item.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => c.body)].join('\n\n');

const plain = (s: string) => s.toLowerCase().replace(/\\(.)/g, '$1').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
/** Just a number or a yes: it says nothing on its own about what was accepted. */
const BARE_PICK = /^[\W\d]*(?:\b(?:yes|yeah|yep|ok|okay|sure|ryan|he|picked|chose|option)\b[\W\d]*)*$/i;

/** The lines we wrote for him on a record from before the second list, which could list them as asks. A newer one can't: they'd be on both lists. */
const oldDrafts = (record: AskRecord): string[] => record.notTaken ? [] : readHisWords(record.source).others.filter(q => q.why === WHY_OURS).map(q => q.words);
/** His words on the item: those given as his, and those the reviewer found to be. An older record had no such list, so there every open one counts. */
const hisWords = (record: AskRecord): string[] => [...ryanQuotes(record.source),
  ...(record.notTaken ? record.notTaken.filter(q => q.his).map(q => q.words) : readHisWords(record.source).others.filter(q => !q.settled).map(q => q.words))];

/** Why these aren't his words on the item, or null. */
function notHisWords(words: string, option: string | undefined, record: AskRecord, field = 'option'): string | null {
  const w = plain(words);
  if (!w) return 'gives no words of his';
  if (!hisWords(record).some(q => plain(q).includes(w))) return `quotes "${words}", which isn't in his words on ${record.item}`;
  if (BARE_PICK.test(words)) {
    if (!option) return `rests on "${words}" alone: add "${field}", the words of what he picked`;
    if (!plain(record.source).includes(plain(option))) return `says he picked "${option}", which isn't on ${record.item}`;
  }
  return null;
}

/**
 * CIV-7858: every sentence of the item with these words, in quotation marks or not, for a quote the reviewer found to be his. None where
 * the words also run over two sentences or lines, since that place belongs to no one sentence.
 */
function sentencesWith(words: string, source: string): string[] {
  const w = flat(words), times = (text: string) => w ? [...flat(text).matchAll(new RegExp(`(?<!\\S)${w}(?!\\S)`, 'g'))].length : 0;
  const all = source.split('\n').flatMap(line => {
    const cuts = [...unquoted(line).matchAll(new RegExp(SENTENCE_END.source, 'g'))].map(m => m.index + m[0].length);
    return [0, ...cuts].map((from, i) => line.slice(from, cuts[i]));
  });
  const found = all.filter(s => times(s) > 0);
  return found.reduce((n, s) => n + times(s), 0) === times(source) ? found : [];
}

/** CIV-7687: why his words can't be set aside as being about another item, or null. Only the item's own text can point there. */
function notAbout(q: Judged, record: AskRecord): string | null {
  if (q.result === 'FAIL') return 'it was judged as not met here';
  if (q.about === record.item) return 'that is this item';
  // The same words can be given twice, once about that item and once about this one: every sentence has to point there, and only there.
  const given = readHisWords(record.source).his.filter(h => plain(h.words) === plain(q.words)).flatMap(h => h.sentences);
  const sentences = given.length || !record.notTaken?.some(n => n.his === true && n.words === q.words) ? given : sentencesWith(q.words, record.source);
  const named = sentences.map(s => s.match(/\b(?:CIV|RYN)-\d+\b/g) ?? []);
  if (!named.length || named.some(n => !n.includes(q.about!))) return 'a sentence that gives it as his doesn\'t name that item';
  if (named.some(n => n.includes(record.item))) return 'a sentence that gives it as his names this item too';
  return q.saw.trim() ? null : '"saw" doesn\'t say why it asks nothing here';
}

/**
 * CIV-7759: why this difference can't be settled by main or an earlier decision, or null: it touches Ryan's own words, puts words on
 * screen, or changes a colour, a filter or a number in a rule. The reviewer answers all three; his words are also looked for here.
 */
function touchesHis({ what, outcome }: Difference, record: AskRecord): string | null {
  const t = (outcome as LiveOutcome | DecidedOutcome).touches;
  const asked = [['hisWords', 'Ryan\'s own words'], ['newWords', 'words added on screen'], ['colourFilterOrNumber', 'a map colour, a filter or a number in a rule']] as const;
  for (const [key, said] of asked) if (t?.[key] !== false) return t?.[key] === true ? `touches ${said}` : `doesn't say whether it touches ${said} ("touches": { "${key}": false })`;
  const his = hisWords(record).map(plain), said = plain(what);
  const quoted = [...said.matchAll(/"([^"]+)"/g)].map(m => m[1].trim()).filter(w => /[a-z].*[a-z]/.test(w));
  const hit = quoted.find(w => his.some(h => h.includes(w))) ?? his.find(h => h.split(' ').length > 1 && said.includes(h));
  return hit ? `touches Ryan's own words: "${hit}"` : null;
}

/** An outcome in words, for the comment on Linear. */
export const outcomeText = (o: Outcome | null): string => !o ? 'no outcome' : 'open' in o ? `still open, ${o.open}`
  : 'live' in o ? `the live version already does this (main ${o.live.main.slice(0, 7)}, this branch ${o.live.branch.slice(0, 7)}, a picture of each saved)`
    : 'decided' in o ? `already decided by ${o.decided.by} on ${o.decided.date}: ${o.decided.link}`
      : `Ryan: "${o.ryan}"${o.option ? ` (${o.option})` : ''}`;

/** What both briefs say about outcomes. "A later commit explains it" and "not checked" are still not outcomes. */
export const outcomeBrief = (): string => `- Leave an outcome null unless one of these holds. You set it yourself, never the chat that built the change:
   - He has already accepted that difference in his own words on the item: { "ryan": "his words" } (for a bare pick like "1", add "option": the words of what he picked).
   - The live version already does this: { "live": { "main": "<main's commit>", "branch": "<the commit you looked at>", "pictures": ["<main's>", "<the branch's>"] }, "touches": { "hisWords": false, "newWords": false, "colourFilterOrNumber": false } }. Run both, take a picture of each, and save them in ${picturesDir()}.
   - It was already decided before this review: { "decided": { "link": "...", "by": "Ryan" or "Strategy", "date": "2026-12-28" }, "touches": the same three }. The link is the decision log's entry (decisions/2026-12.md#CIV-123) or the Linear comment with Strategy's ruling.
   - "touches" is true where the difference touches Ryan's own words, adds words on screen, or changes a map colour, a filter or a number in a rule. Then leave the outcome null.
  "It differs by context", "a later commit explains it" and "not checked" are not outcomes. The manager settles the rest: { "open": "CIV-123" } for an item that is still open.`;

// ---------- The record ----------

/** What belongs on the record's second list: with the forms of CIV-7709 on a record made since. */
const othersOf = (source: string, reads: AskRecord['reads']): OtherQuote[] => [...readHisWords(source).others, ...(reads === 2 ? readMissedWords(source) : [])];

/** A merged item's record has no branch of its own to go stale against; this stands in for its patch. */
export const MERGED = 'merged';

const notTakenOf = (o: OtherQuote, from: string): NotTaken => ({ words: o.words, from, sentence: o.sentence, why: o.why, his: o.settled ? false : null, because: o.settled ? o.why : '' });
/** With no quote on the item, the item itself is the ask. */
const itemAsAsk = (title: string): Judged => ({ words: title, from: NO_WORDS, result: null, saw: '' });
const NO_WORDS = 'the item (no words of his on it)';

/** A quote that leaves the asks takes its answer along, so a FAIL never vanishes with it. */
function movedOver(o: OtherQuote, was: Judged | undefined): NotTaken {
  const moved = notTakenOf(o, was?.from ?? 'the item');
  return was?.result || was?.saw.trim() ? { ...moved, because: `${o.why}; it was judged ${was.result ?? 'without a result'} before (${was.saw.trim() || 'nothing noted'})` } : moved;
}

/**
 * CIV-7687: a record made before the second list, read again with it. Every answer stays. A quote that was judged stays an ask,
 * unless it is a line we wrote for him: then what the reviewer saw goes with it to the second list. An empty one it no longer takes moves there too.
 */
export function rereadRecord(record: AskRecord): AskRecord {
  const read = { his: readHisWords(record.source).his, others: othersOf(record.source, 2) };
  const kept = record.quotes.filter(q => q.from !== NO_WORDS || q.result);
  const judged = (q: Judged) => !!(q.result || q.replacedBy);
  const other = (words: string) => read.others.find(o => o.words === words);
  const quotes = kept.filter(q => !other(q.words) || (judged(q) && other(q.words)!.why !== WHY_OURS))
    .map(q => ({ ...q, sentence: q.sentence ?? read.his.find(h => h.words === q.words)?.sentence }));
  for (const h of read.his) if (!quotes.some(q => plain(q.words) === plain(h.words))) quotes.push({ words: h.words, from: 'the item, read again', sentence: h.sentence, result: null, saw: '' });
  const notTaken = read.others.map(o => record.notTaken?.find(n => n.words === o.words) ?? (quotes.some(q => q.words === o.words)
    ? { ...notTakenOf(o, 'the item'), his: true, because: 'the reviewer judged it as his before this list existed' }
    : movedOver(o, record.quotes.find(q => q.words === o.words))));
  if (!quotes.length) quotes.push(itemAsAsk(record.title));
  return { ...record, quotes, notTaken, reads: 2 };
}

export function newRecord(item: AskItem, branch: { name: string; commit: string; patch: string }, at: string): AskRecord {
  const source = sourceText(item);
  const dated = [{ body: `${item.title}\n${item.description}`, from: 'the item' }, ...[...item.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => ({ body: c.body, from: `comment of ${c.createdAt.slice(0, 10)}` }))];
  const quotes: Judged[] = [], notTaken: NotTaken[] = [];
  const all = { others: othersOf(source, 2) };
  for (const { body, from } of dated) {
    const read = readHisWords(body);
    for (const { words, sentence } of read.his) if (!quotes.some(q => q.words === words)) quotes.push({ words, from, sentence, result: null, saw: '' });
    for (const o of read.others) if (all.others.some(q => q.words === o.words) && !notTaken.some(q => q.words === o.words)) notTaken.push(notTakenOf(all.others.find(q => q.words === o.words)!, from));
  }
  // Matched by the words alone, since a passage can run over two lines. One said again further on is in the last place that has it.
  const fromOf = (o: OtherQuote) => {
    const has = (words: string) => dated.filter(d => flat(d.body).includes(flat(words))).map(d => d.from);
    return has(o.words)[0] ?? has(o.sentence).at(-1) ?? 'the item';
  };
  // Read from the whole text: "he" can stand in a comment that doesn't name him.
  for (const o of all.others) if (!notTaken.some(q => q.words === o.words)) notTaken.push(notTakenOf(o, fromOf(o)));
  if (!quotes.length) quotes.push(itemAsAsk(item.title));
  return { item: item.id, title: item.title, branch: branch.name, commit: branch.commit, patch: branch.patch, at, source, quotes, notTaken, reads: 2, steps: STEPS.map(step => ({ step, saw: '' })), differences: [], noDifferences: false };
}

/** CIV-7310: a reviewer has written in it, so starting the check again would wipe what they saw. */
export const hasAnswers = (r: AskRecord): boolean =>
  r.noDifferences || r.differences.length > 0 || !!r.notTaken?.some(q => q.his === true || (q.his === false && q.because !== q.why) || (q.his === null && q.because.trim())) || r.quotes.some(q => q.result || q.saw.trim() || q.replacedBy || q.about) || r.steps.some(s => s.saw.trim());

/**
 * CIV-7687: what the second list still lacks. It is worked out again from the item, so a quote given as his can't be put there, and
 * one that belongs there can't be taken off without a word.
 */
function notTakenProblems(record: AskRecord, listed: (words: string) => boolean): string[] {
  const out: string[] = [], others = othersOf(record.source, record.reads);
  // A record from before the list judged every one of these, so one that is missing was taken off (or the whole list was).
  if (!record.notTaken) return others.filter(o => !o.settled && !listed(o.words)).map(o => `"${o.words}" is near his name on the item, and the check doesn't say whether it is his: run ask-check with --reread`);
  for (const o of others) if (!record.notTaken.some(q => q.words === o.words)) out.push(`"${o.words}" is near his name on the item, and the check no longer says why it wasn't taken as his`);
  for (const q of record.notTaken) {
    const o = others.find(x => x.words === q.words);
    if (!o) out.push(`"${q.words}" is listed as not his, but the item gives it as his words`);
    else if (q.his === true) { if (!listed(q.words)) out.push(`"${q.words}" was found to be his, but isn't among the quotes`); }
    else if (listed(q.words)) out.push(`"${q.words}" is both among the quotes and on the list of what isn't his: say which`);
    else if (o.settled) continue;
    else if (q.his !== false) out.push(`not decided whether these are his words: "${q.words}"`);
    else if (!q.because.trim()) out.push(`"${q.words}" is marked as not his without saying why`);
  }
  return out;
}

/** Everything the record still lacks, in words; empty when it is complete. `patch` is the branch's visible change now. */
export function recordProblems(record: AskRecord, patch: string, isOpen: (id: string) => boolean | null): string[] {
  const out: string[] = [];
  if (record.patch !== patch) out.push(`the check is of an older version of this branch (${record.commit.slice(0, 7)}): run ask-check again`);
  // A record made before CIV-7004 can list a line we wrote for him. It isn't an ask, but the record still needs a real one.
  const ours = oldDrafts(record);
  const asks = record.quotes.filter(q => !ours.includes(q.words));
  // CIV-7314: a failed quote taken off the list, and written up as a difference with an open item, must not pass.
  if (!record.quotes.length) out.push('it lists none of his words, and no ask in their place: run ask-check again');
  const listed = (words: string) => record.quotes.some(q => plain(q.words) === plain(words));
  for (const { words, later } of readHisWords(record.source).his) if (!listed(words) && !(later && !record.notTaken)) out.push(`his words are missing from the check: "${words}"`);
  out.push(...notTakenProblems(record, listed));
  if (record.quotes.length && !asks.length) out.push('its only quote is a line we wrote for Ryan, not his words: run ask-check again');
  for (const q of asks) {
    const his = `"${q.words}"`;
    if (q.replacedBy) {
      const why = notHisWords(q.replacedBy, q.replacedByOption, record, 'replacedByOption');
      if (why) out.push(`${his} is marked as replaced, but that ${why}`);
    } else if (q.about) {
      const why = notAbout(q, record);
      if (why) out.push(`${his} is marked as about ${q.about}, but ${why}`);
    } else if (q.result === 'FAIL') out.push(`not met: ${his}${q.saw ? ` (${q.saw})` : ''}`);
    else if (q.result !== 'PASS') out.push(`not judged: ${his}`);
    else if (!q.saw.trim()) out.push(`passed without saying what was seen: ${his}`);
  }
  for (const s of STEPS) if (!record.steps.find(r => r.step === s)?.saw.trim()) out.push(`step not done: ${s}`);
  if (!record.differences.length && !record.noDifferences) out.push('no differences listed, and the reviewer doesn\'t say there are none');
  for (const d of record.differences) {
    const o = d.outcome && typeof d.outcome === 'object' ? d.outcome : null;
    if (o && 'ryan' in o && typeof o.ryan === 'string') {
      const why = notHisWords(o.ryan, o.option, record);
      if (why) out.push(`"${d.what}" ${why}`);
    } else if (o && 'open' in o && /^(CIV|RYN)-\d+$/.test(String(o.open))) {
      const open = isOpen(o.open);
      if (open === false) out.push(`"${d.what}" points to ${o.open}, which is closed`);
      if (open === null) out.push(`"${d.what}" points to ${o.open}, which couldn't be read from Linear`);
    } else if (o && ('live' in o || 'decided' in o) && Object.keys(o).filter(k => k !== 'touches').length === 1) {
      const why = touchesHis(d, record) ?? ('live' in o ? liveProblem(o as LiveOutcome, record) : decidedProblem(o as DecidedOutcome, record));
      if (why) out.push(`"${d.what}" ${why}`);
    } else out.push(`no outcome for: ${d.what} (needs his own words accepting it, an open Linear item, or proof that main already does it or that it was decided before)`);
  }
  return out;
}

/** The complete record's differences that are still open, as "what (CIV-1)". */
export const stillOpen = (record: Pick<AskRecord, 'differences'>): string[] =>
  record.differences.flatMap(d => d.outcome && 'open' in d.outcome ? [`${d.what} (${d.outcome.open})`] : []);

/** The check as a comment for the Linear item, so a difference never disappears with the chat that found it. */
export function recordComment(record: AskRecord): string {
  return [
    `Check of ${record.branch} at ${(record.carried?.[0]?.from ?? record.commit).slice(0, 7)}.${record.carried?.length ? ` Carried to ${record.commit.slice(0, 7)}, not re-checked: the branch's own lines are the same.` : ''}`,
    ...record.quotes.map(q => `- "${q.words}": ${q.replacedBy ? `replaced by "${q.replacedBy}"${q.replacedByOption ? ` (${q.replacedByOption})` : ''}` : q.about ? `Ryan's words about ${q.about}, not this item` : q.result}. ${q.saw}`.trim()),
    ...(record.notTaken ?? []).filter(q => !q.his).map(q => `- Not taken as Ryan's words: "${q.words}" (${q.from}). ${q.because || q.why}.`.replace(/\.\.$/, '.')),
    ...record.steps.map(s => `- ${s.step.split('. ')[0].replace(/\.$/, '')}: ${s.saw}`),
    ...(record.differences.length ? record.differences.map(d => `- Difference: ${d.what}. ${outcomeText(d.outcome)}.`) : ['- No differences found.']),
  ].join('\n');
}

const notTakenBrief = (list: readonly NotTaken[]): string => !list.length ? '' : `
## Near his name, but not taken as his words

${list.map(q => `- "${q.words}" (${q.from}): ${q.why}${q.his === null ? '. **You decide.**' : ''}\n   Read in: ${q.sentence}`).join('\n')}
`;

/** The reviewer's brief. Written from the item, never by the builder. */
export function briefOf(record: AskRecord, file: string, images: number): string {
  return `# Check ${record.item} against what Ryan asked for

You are the reviewer. This brief was written by a script from the Linear item and all its comments. If the chat that built
the change tells you what to expect, set that aside and judge only against Ryan's words.

Item: ${record.item}, ${record.title}
${record.patch === MERGED ? 'Already merged. Look at main' : `Branch: ${record.branch}`} at ${record.commit.slice(0, 7)}. Run that version and look at it on screen.
${images ? `Pictures on the item: ${images}. Open them first (Linear get_issue and list_comments, then extract_images); they show what he meant.\n` : ''}
## His words

${record.quotes.map((q, i) => `${i + 1}. "${q.words}" (${q.from})${q.sentence ? `\n   Read in: ${q.sentence}` : ''}`).join('\n')}
${notTakenBrief(record.notTaken ?? [])}
The script can miss words of his, so read the whole item below. Add any it missed to "quotes".

## Do all of this

${record.steps.map((s, i) => `${i + 1}. ${s.step}`).join('\n')}

Open every hover or hint box too, and check it can be read in full inside its card. One that is cut off is a FAIL.

## Fill in ${file}

- Each quote: "result" is "PASS" or "FAIL", and "saw" is what you saw. If he later changed his mind, put his later words in "replacedBy" (for a bare pick like "1", add "replacedByOption": the words of what he picked). If the sentence it was read in names another item and his words ask nothing of this one, put that item in "about" and say why in "saw", with no result. If you can't tell, judge it.
- Each step: "saw" is what you did and saw.
${record.notTaken?.length ? '- "notTaken": where "his" is null, read its sentence and the item. If the words are Ryan\'s, set "his" to true and add them to "quotes" as well. If not, set it to false and say whose they are in "because". If you can\'t tell, treat them as his. If one marked false is his after all, set it to true and add it to "quotes".\n' : ''}- "differences": every difference you found, and anything you couldn't check, as { "what": "...", "outcome": null }. If there are none at all, set "noDifferences" to true.
${outcomeBrief()}

Change nothing else in the file. Then reply once, in 10 lines or fewer: each FAIL and each difference, in plain words.

## The item, in full

${record.source}
`;
}

// ---------- What counts as visible ----------

/** Files whose change can show on the site. Tests, data files and the MCP's own code can't. */
export function canShow(path: string): boolean {
  if (/(^|\/)__tests__\/|\.test\.[jt]sx?$|\.d\.ts$|\.snap$/.test(path)) return false;
  if (/^shared\/(data\/|mcp)/i.test(path)) return false;
  return /^(src|public|shared)\//.test(path) || path === 'index.html';
}

/** A template literal's own text, with each ${...} expression (nested braces included) left out. */
function templateText(t: string): string {
  let out = '';
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '$' && t[i + 1] === '{') {
      let depth = 1;
      for (i += 2; i < t.length && depth; i++) depth += t[i] === '{' ? 1 : t[i] === '}' ? -1 : 0;
      i--;
      out += ' ';
    } else out += t[i];
  }
  return out;
}

/** The words, tags, classes and styles on one line of code: what a person could see change. */
export function shownParts(line: string, path: string): string[] {
  const code = line.trim();
  // CIV-6826: a re-export ends in from "file". A notice that says "from" ("No routes pick up riders here from ...") is words.
  if (/^(\/\/|\/?\*|import\b|export\b[^'"`]*\bfrom\s*['"])/.test(code) || /\bnew Error\(|console\./.test(code)) return [];
  if (/\.(css|html|svg|json|txt|webmanifest)$/.test(path)) return code ? [code] : [];
  const parts: string[] = [];
  for (const m of code.matchAll(/"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|`([^`]*)`/g)) {
    // CIV-6521: a template's ${...} parts are code (a path built from names reads as words otherwise).
    const s = m[1] ?? m[2] ?? (m[3] !== undefined ? templateText(m[3]) : '');
    if (/[A-Za-z]\S*\s+\S/.test(s)) parts.push(s.trim());
  }
  if (/\.tsx$/.test(path)) {
    // CIV-6521: a JSX tag's `<` never follows a name or a closing bracket; a type argument's does (Set<number>, useState<T>(),
    // Array<string>[]), so those are code, not tags.
    for (const m of code.matchAll(/(?<![\w$.)\]])<([A-Za-z][\w.]*)(?=[\s/>]|$)/g)) parts.push(`<${m[1]}`);
    for (const m of code.matchAll(/\b(className|style|aria-label|title|placeholder|hidden|disabled|on[A-Z]\w+)=/g)) parts.push(`${m[1]}=`);
    for (const m of code.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)) parts.push(m[1].trim());
    if (/^[A-Z][^;={}()<>]*\s[^;={}()<>]*$/.test(code)) parts.push(code);
  }
  return parts;
}

/**
 * What a `git diff -U0` adds or removes on screen, each side's parts counted across all files, so code that only moved
 * cancels out. Empty for a refactor.
 */
export function shownChanges(diff: string): string[] {
  const count = new Map<string, number>();
  let path = '';
  for (const line of diff.split('\n')) {
    const file = /^diff --git a\/.* b\/(.*)$/.exec(line);
    if (file) { path = file[1]; continue; }
    if (!canShow(path) || !/^[+-]/.test(line) || /^(\+\+\+|---)( |$)/.test(line)) continue;
    for (const p of shownParts(line.slice(1), path)) count.set(p, (count.get(p) ?? 0) + (line[0] === '+' ? 1 : -1));
  }
  return [...count].filter(([, n]) => n !== 0).map(([p]) => p);
}

/** A commit that changes nothing visible says so: `Visible: no - <why>`. The reason, or null. One commit's message only. */
export function saysNotVisible(messages: string): string | null {
  return /^Visible: no\s*[-–:,]\s*(\S.*)$/im.exec(messages)?.[1].trim() ?? null;
}

export interface BranchCommit { sha: string; message: string; /** It changes a file that can show on the site. */ canShow: boolean }

/**
 * CIV-6826: whether the whole branch says it changes nothing visible. A `Visible: no` line speaks for its own commit only, so
 * every commit that changes a site file needs one, and a `Visible: yes` anywhere on the branch overrules them all (CIV-6453
 * passed as "memory only" on an older commit's line, with stop cards changed after it). `why` is null when it doesn't say so;
 * `unsaid` are the commits that lack the line and `yes` those that say it shows.
 */
export function branchNotVisible(commits: readonly BranchCommit[]): { why: string | null; unsaid: string[]; yes: string[] } {
  const yes = commits.filter(c => /^Visible: yes\b/im.test(c.message)).map(c => c.sha);
  const reasons = commits.filter(c => c.canShow).map(c => ({ sha: c.sha, why: saysNotVisible(c.message) }));
  const unsaid = reasons.filter(r => !r.why).map(r => r.sha);
  const why = reasons.length && !yes.length && !unsaid.length ? [...new Set(reasons.map(r => r.why))].join('; ') : null;
  return { why, unsaid, yes };
}

/**
 * CIV-6388: the umbrella items a branch builds one part of, from its commits' `Part of: CIV-6368` lines. Those are context:
 * the umbrella's quotes cover every part, so one part's branch could never meet them all, and the gate leaves them out.
 */
export function partOf(messages: string): string[] {
  return [...new Set([...messages.matchAll(/^Part of:\s*(.+)$/gim)].flatMap(m => m[1].match(/\bCIV-\d+\b/g) ?? []))];
}

/**
 * The Linear items named in the subjects of the commits that can show, plus the one given for the merge, less the umbrella
 * items a `Part of:` line names (CIV-6388). Empty when the branch names only umbrellas: the gate then asks for the part's own item.
 */
export const itemsOf = (given: string, subjects: readonly string[], context: readonly string[] = []): string[] =>
  [...new Set([given, ...subjects.flatMap(s => s.match(/\bCIV-\d+\b/g) ?? [])])].filter(item => item && !context.includes(item));

// ---------- What the check can't see ----------

/**
 * Files that can change a figure without changing a word on screen. This check can't judge those: the merge only warns. The MCP's own code
 * counts too, with the two helpers it runs from outside mcp/ (CIV-7905); the rest of workers/ and local-api/ only serves, records or runs on this Mac.
 */
export const canMoveFigures = (path: string): boolean => /^(pipeline|config|shared|mcp|workers\/atlas-mcp)\/|^local-api\/liveFiles\.ts$/.test(path)
  && !/(^|\/)__(tests|fixtures)__\/|\.test\.[jt]sx?$|\.d\.ts$|^mcp\/gate\/|^(mcp|workers)\/.*\.(md|py)$/.test(path);
export const FIGURES_WARNING = 'figures may change: needs a data read';

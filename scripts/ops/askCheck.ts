/**
 * CIV-6029: the check record behind "Ready to Ship". CIV-5297 and CIV-5554 were passed although the reviewer had written
 * down what was missing from Ryan's ask. Now each difference needs an outcome before merge-ready.sh merges the branch:
 * Ryan's own words accepting it, or an open Linear item. "It differs by context" is not one.
 *
 * ask-check.ts writes the record and the reviewer's brief from Linear; ask-check-gate.ts (run by merge-ready.sh) reads it.
 * Records live in the git folder every worktree shares (<git common dir>/ask-checks), never in a commit.
 */

/** A difference is settled only by one of these. `option` goes with a bare pick ("1"): the words of what he picked. */
export type Outcome = { ryan: string; option?: string } | { open: string };
export interface Judged { words: string; from: string; result: 'PASS' | 'FAIL' | null; saw: string; /** His later words that replace this ask. */ replacedBy?: string; /** With a bare pick as those words: the words of what he picked (CIV-6907). */ replacedByOption?: string }
export interface Step { step: string; saw: string }
export interface Difference { what: string; outcome: Outcome | null }
export interface AskRecord {
  item: string; title: string; branch: string; commit: string; /** patchOf the visible change that was checked. */ patch: string; at: string;
  /** The item and its comments as read from Linear when the check started: where his words are looked up. */
  source: string;
  quotes: Judged[]; steps: Step[]; differences: Difference[];
  /** The reviewer says so when there are none, so an empty list is never a forgotten one. */
  noDifferences: boolean;
  /** Each time the record was moved to a new commit without a new look (ask-check --carry). */
  carried?: Array<{ from: string; to: string; at: string }>;
}

export interface AskItem { id: string; title: string; description: string; comments: Array<{ body: string; createdAt: string }> }

/** What every check does, whatever the item (CIV-6027's causes: nobody clicked, one city, half the pages). */
export const STEPS = [
  'Put the change side by side with the screen Ryan pointed to, or the one his words name. List every difference, however small.',
  'Click or tap everything that can be clicked on both. Say what each one did.',
  'Look at the city in his screenshot and two others. Say which.',
  'Open each page the item names once as a first-time visitor (a fresh browser profile).',
] as const;

// ---------- Ryan's words ----------

const QUOTED = /"((?:\\.|[^"\\])+)"|“([^”]+)”/g;
/** Where a line starts speaking of his words. */
const ATTRIBUTED = /\bRyan\b|\b[Hh]is (?:exact )?words|\bQuote:/g;
/** How far past that his words may start, when no colon leads into them. */
const NEAR = 160;
/** What may sit between two of his quotes in a row: `"a" and "b"`, `"a" / "b"`, `"a". Then: "b"`, `"1", confirmed as "b"`. */
const JOIN = /^[\s.,;:/*]*(?:(?:and|then|also|confirmed as)[\s.,;:/*]*)*$/i;
/** CIV-6640: a sentence end. His name never reaches across one to a quote (CIV-6453: "...an answer from Ryan for item 2. The one chat line saying "x"..."). */
const SENTENCE_END = /(?<!\b(?:St|Ste|Dr|Mt|Ave|Rd|Blvd|No|Jr|Sr|Mr|Ms|Mrs|vs|e\.g|i\.e))[.!?][)\]*]*\s+(?=[A-Z*\[(])/;
/** CIV-6640: words that say a quote in the same sentence isn't his. */
const NOT_HIS = /\b(?:claim(?:s|ed)?|chat line|not his|isn't his|no words of his|not Ryan's|isn't Ryan's)\b/i;
/** CIV-7004: his name as the one a line is written for ("For Ryan, one line when it ships: ..."), so what it quotes is our draft. */
const WRITTEN_FOR_HIM = /(?<!\baccording )\b(?:for|to|tell(?:s|ing)?|told|ask(?:s|ed|ing)?)[\s*]+$/i;
/** CIV-7004: ...unless it goes on to give his answer ("Asked Ryan, who picked "1"") or his own rule ("No question for Ryan: his Dec 7 rule ("...")"). */
const HE_ANSWERS = /\b(?:who|his|said|says|picked|picks|chose|answer(?:s|ed)?|repl(?:y|ies|ied)|wrote|typed|confirmed)\b/i;
/**
 * CIV-6640: "Ryan's line" ("Ryan's draft line:", "Ryan's final line is") is the line we wrote for him, unless it goes on to give his answer.
 * CIV-7300: only a draft's own words may sit in between, and the line must be what is quoted: a colon, "is" or the quote comes after it, with
 * at most a short bracket first ("(draft)"), or our own note on when it goes to him ("once it's live:"). "Ryan's note on line colour: "..."" is his.
 */
const HIS_LINE = /^Ryan['’]s[\s*]+(?:(?:new|final|one|draft(?:ed)?|suggested|proposed)[\s*-]+){0,2}line(?:[\s*]*\([^()"“]{1,40}\))?(?:[\s*]*[:"“]|[\s*]+is\b|,?[\s*]+once\b[^:"“]*:)/i;
/** A line's text with every quote blanked to the same length, so a quoted label's full stop or words never count. */
const unquoted = (line: string): string => line.replace(QUOTED, m => ' '.repeat(m.length));

/**
 * Every quote attributed to Ryan in the text, in order, without repeats. A line can quote a label before it gets to him
 * ('Ryan, when told the "All routes" card is an agency card: "lmfao ..."'), so the first quote after a colon wins.
 */
export const ryanQuotes = (text: string): string[] => quotesNearHim(text).his;

/** The quotes beside Ryan's name: his own words, and the lines we wrote for him (never his, whatever a check made of them). */
function quotesNearHim(text: string): { his: string[]; ours: string[] } {
  const his: string[] = [], ours: string[] = [];
  for (const line of text.split('\n')) {
    const bare = unquoted(line);
    const quotes = [...line.matchAll(QUOTED)].map(q => ({ start: q.index, end: q.index + q[0].length, words: (q[1] ?? q[2]).replace(/\\(.)/g, '$1').trim() }));
    for (const lead of line.matchAll(ATTRIBUTED)) {
      const from = lead.index + lead[0].length;
      if (quotes.some(q => q.start < lead.index && q.end > lead.index)) continue; // his name inside a quote
      // Only quotes in the lead's own sentence, and none in a sentence that says they aren't his.
      const ends = bare.slice(from).search(SENTENCE_END);
      const stop = ends < 0 ? line.length : from + ends + 1;
      const begins = Math.max(0, ...[...bare.slice(0, lead.index).matchAll(new RegExp(SENTENCE_END.source, 'g'))].map(m => m.index + 1));
      if (NOT_HIS.test(bare.slice(begins, stop))) continue;
      const forHim = WRITTEN_FOR_HIM.test(bare.slice(begins, lead.index)) || HIS_LINE.test(line.slice(lead.index));
      const draft = (start: number) => forHim && !HE_ANSWERS.test(bare.slice(from, start));
      // The first quote must sit in that sentence; JOIN may then carry on past it ("x". Then: "y").
      const after = quotes.filter(q => q.start >= from);
      let at = after.findIndex(q => q.start < stop && /:[\s*]*$/.test(line.slice(from - 1, q.start)));
      if (at < 0) at = after.length && after[0].start < stop && after[0].start - from <= NEAR ? 0 : after.length;
      for (let k = at; k < after.length && (k === at || JOIN.test(line.slice(after[k - 1].end, after[k].start))); k++) (draft(after[at].start) ? ours : his).push(after[k].words);
    }
  }
  return { his: [...new Set(his)], ours: [...new Set(ours)].filter(q => !his.includes(q)) };
}

export const sourceText = (item: AskItem): string =>
  [item.title, item.description, ...[...item.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => c.body)].join('\n\n');

const plain = (s: string) => s.toLowerCase().replace(/\\(.)/g, '$1').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
/** Just a number or a yes: it says nothing on its own about what was accepted. */
const BARE_PICK = /^[\W\d]*(?:yes|yeah|yep|ok|okay|sure)?[\W\d]*$/i;

/** Why these aren't his words on the item, or null. */
function notHisWords(words: string, option: string | undefined, record: AskRecord, field = 'option'): string | null {
  const w = plain(words);
  if (!w) return 'gives no words of his';
  if (!ryanQuotes(record.source).some(q => plain(q).includes(w))) return `quotes "${words}", which isn't in his words on ${record.item}`;
  if (BARE_PICK.test(words)) {
    if (!option) return `rests on "${words}" alone: add "${field}", the words of what he picked`;
    if (!plain(record.source).includes(plain(option))) return `says he picked "${option}", which isn't on ${record.item}`;
  }
  return null;
}

// ---------- The record ----------

/** A merged item's record has no branch of its own to go stale against; this stands in for its patch. */
export const MERGED = 'merged';

export function newRecord(item: AskItem, branch: { name: string; commit: string; patch: string }, at: string): AskRecord {
  const source = sourceText(item);
  const dated = [{ body: `${item.title}\n${item.description}`, from: 'the item' }, ...[...item.comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(c => ({ body: c.body, from: `comment of ${c.createdAt.slice(0, 10)}` }))];
  const quotes: Judged[] = [];
  for (const { body, from } of dated) for (const words of ryanQuotes(body)) if (!quotes.some(q => q.words === words)) quotes.push({ words, from, result: null, saw: '' });
  // With no quote on the item, the item itself is the ask.
  if (!quotes.length) quotes.push({ words: item.title, from: 'the item (no words of his on it)', result: null, saw: '' });
  return { item: item.id, title: item.title, branch: branch.name, commit: branch.commit, patch: branch.patch, at, source, quotes, steps: STEPS.map(step => ({ step, saw: '' })), differences: [], noDifferences: false };
}

/** CIV-7310: a reviewer has written in it, so starting the check again would wipe what they saw. */
export const hasAnswers = (r: AskRecord): boolean =>
  r.noDifferences || r.differences.length > 0 || r.quotes.some(q => q.result || q.saw.trim() || q.replacedBy) || r.steps.some(s => s.saw.trim());

/** Everything the record still lacks, in words; empty when it is complete. `patch` is the branch's visible change now. */
export function recordProblems(record: AskRecord, patch: string, isOpen: (id: string) => boolean | null): string[] {
  const out: string[] = [];
  if (record.patch !== patch) out.push(`the check is of an older version of this branch (${record.commit.slice(0, 7)}): run ask-check again`);
  // A record made before CIV-7004 can list a line we wrote for him. It isn't an ask, but the record still needs a real one.
  const { ours } = quotesNearHim(record.source);
  const asks = record.quotes.filter(q => !ours.includes(q.words));
  // CIV-7314: a failed quote taken off the list, and written up as a difference with an open item, must not pass.
  if (!record.quotes.length) out.push('it lists none of his words, and no ask in their place: run ask-check again');
  for (const words of ryanQuotes(record.source)) if (!record.quotes.some(q => plain(q.words) === plain(words))) out.push(`his words are missing from the check: "${words}"`);
  if (record.quotes.length && !asks.length) out.push('its only quote is a line we wrote for Ryan, not his words: run ask-check again');
  for (const q of asks) {
    const his = `"${q.words}"`;
    if (q.replacedBy) {
      const why = notHisWords(q.replacedBy, q.replacedByOption, record, 'replacedByOption');
      if (why) out.push(`${his} is marked as replaced, but that ${why}`);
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
    } else out.push(`no outcome for: ${d.what} (needs his own words accepting it, or an open Linear item)`);
  }
  return out;
}

/** The complete record's differences that are still open, as "what (CIV-1)". */
export const stillOpen = (record: Pick<AskRecord, 'differences'>): string[] =>
  record.differences.flatMap(d => d.outcome && 'open' in d.outcome ? [`${d.what} (${d.outcome.open})`] : []);

/** The check as a comment for the Linear item, so a difference never disappears with the chat that found it. */
export function recordComment(record: AskRecord): string {
  const outcome = (o: Outcome | null) => !o ? 'no outcome' : 'open' in o ? `still open, ${o.open}` : `Ryan: "${o.ryan}"${o.option ? ` (${o.option})` : ''}`;
  return [
    `Check of ${record.branch} at ${(record.carried?.[0]?.from ?? record.commit).slice(0, 7)}.${record.carried?.length ? ` Carried to ${record.commit.slice(0, 7)}, not re-checked: the branch's own lines are the same.` : ''}`,
    ...record.quotes.map(q => `- "${q.words}": ${q.replacedBy ? `replaced by "${q.replacedBy}"${q.replacedByOption ? ` (${q.replacedByOption})` : ''}` : q.result}. ${q.saw}`.trim()),
    ...record.steps.map(s => `- ${s.step.split('. ')[0].replace(/\.$/, '')}: ${s.saw}`),
    ...(record.differences.length ? record.differences.map(d => `- Difference: ${d.what}. ${outcome(d.outcome)}.`) : ['- No differences found.']),
  ].join('\n');
}

/** The reviewer's brief. Written from the item, never by the builder. */
export function briefOf(record: AskRecord, file: string, images: number): string {
  return `# Check ${record.item} against what Ryan asked for

You are the reviewer. This brief was written by a script from the Linear item and all its comments. If the chat that built
the change tells you what to expect, set that aside and judge only against Ryan's words.

Item: ${record.item}, ${record.title}
${record.patch === MERGED ? 'Already merged. Look at main' : `Branch: ${record.branch}`} at ${record.commit.slice(0, 7)}. Run that version and look at it on screen.
${images ? `Pictures on the item: ${images}. Open them first (Linear get_issue and list_comments, then extract_images); they show what he meant.\n` : ''}
## His words

${record.quotes.map((q, i) => `${i + 1}. "${q.words}" (${q.from})`).join('\n')}

The script can miss words of his, so read the whole item below. Add any it missed to "quotes".

## Do all of this

${record.steps.map((s, i) => `${i + 1}. ${s.step}`).join('\n')}

Open every hover or hint box too, and check it can be read in full inside its card. One that is cut off is a FAIL.

## Fill in ${file}

- Each quote: "result" is "PASS" or "FAIL", and "saw" is what you saw. If he later changed his mind, put his later words in "replacedBy" (for a bare pick like "1", add "replacedByOption": the words of what he picked).
- Each step: "saw" is what you did and saw.
- "differences": every difference you found, and anything you couldn't check, as { "what": "...", "outcome": null }. If there are none at all, set "noDifferences" to true.
- Leave an outcome null unless he has already accepted that difference in his own words on the item: { "ryan": "his words" } (for a bare pick like "1", add "option": the words of what he picked). "It differs by context" is not an outcome. The manager settles the rest: { "open": "CIV-123" } for an item that is still open.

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

/** Files that can change a figure without changing a word on screen. This check can't judge those: the merge only warns. */
export const canMoveFigures = (path: string): boolean => /^(pipeline|config|shared)\//.test(path) && !/(^|\/)__tests__\/|\.test\.[jt]sx?$|\.d\.ts$/.test(path);
export const FIGURES_WARNING = 'figures may change: needs a data read';

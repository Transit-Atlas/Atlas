/**
 * CIV-7314: a review of only what changed since a full review passed. The first record stays as it is; the second sits beside it
 * (CIV-123.diff.json). The pair counts only while the change is wording, a named list or a fix to something the first review found,
 * nothing in it touches how a figure, colour or filter is worked out, and the second names every changed line and all they can reach.
 *
 * The script reads the code itself and refuses whatever it can't show is one of those: a full review is always the way out.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';
import { canMoveFigures, canShow, MERGED, recordProblems, type AskRecord, type Difference } from './askCheck';
import { builtOnChecked, patchThatCounts, recordsDir } from './askCheckGit';

type Shape = 'wording' | 'named list' | 'fix';
export interface ShortRecord {
  item: string; branch: string; commit: string; at: string;
  /** The full review this goes with, and what its record said when this one started. */
  first: { commit: string; hash: string };
  /** The changed lines, and a hash of them with the lines around them. */
  lines: string[]; patch: string;
  kind: Shape | null; /** For a fix: the difference on the first record it answers, as written there. */ fixes: string;
  /** The reviewer read the lines, and none changes how a figure, colour or filter is worked out. */
  sameWorkings: boolean | null;
  reaches: Array<{ file: string; saw: string }>;
  result: 'PASS' | 'FAIL' | null; saw: string;
  differences: Difference[]; noDifferences: boolean;
  /** Why the reviewer wants a full review instead. Then this pair never counts. */
  fullReview: string;
}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
export const hashOf = (record: AskRecord): string => hash(JSON.stringify(record));
export const shortFile = (item: string): string => join(recordsDir(), `${item}.diff.json`);
export function readShort(item: string): ShortRecord | null {
  const file = shortFile(item);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as ShortRecord : null;
}
export const shortHasAnswers = (s: ShortRecord): boolean => Boolean(s.kind || s.fixes.trim() || s.sameWorkings !== null || s.result || s.saw.trim()
  || s.reaches.some(r => r.saw.trim()) || s.differences.length || s.noDifferences || s.fullReview.trim());

// ---------- What kind of change it is ----------

const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch|lab)a?\(|var\(--/i;
const TEXT_ATTRIBUTES = new Set(['aria-label', 'title', 'placeholder', 'alt']);
/** Names whose text is read by code, not by people. */
const NOT_WORDS = /colou?r|fill|stroke|filter|class|style|key|slug|value|query|expression|url|path|\bid\b|Id$/i;
/** Classes that only place or size things. */
const LAYOUT = /^(?:(?:sm|md|lg|xl|2xl):)*-?(?:[mp][trblxyse]?|gap|space-[xy]|[wh]|(?:min|max)-[wh]|size|flex|grid|inline|block|items|justify|self|content|leading|tracking|font|truncate|whitespace|break|shrink|grow|basis|text-(?:xs|sm|base|lg|\d?xl|left|right|center|balance|pretty|nowrap))(?:-|$)/;
const digits = (s: string) => (s.match(/\d+/g) ?? []).join();
const isText = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail | ts.JsxText =>
  ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) || ts.isJsxText(n);
const partsOf = (n: ts.Node, sf: ts.SourceFile) => n.getChildren(sf).filter(c => !ts.isJSDoc(c) && !(ts.isJsxText(c) && !c.text.trim()));

/** The text of the whole template a piece of text belongs to: "Only " in `Only ${n} buses run` is part of a sentence. */
const sentence = (n: ts.Node & { text: string }): string => {
  const t = ts.isTemplateHead(n) ? n.parent : n.parent.parent;
  return ts.isTemplateExpression(t) ? [t.head, ...t.templateSpans.map(x => x.literal)].map(x => x.text).join(' … ') : n.text;
};

/** Where a string sits: words people read, a class list, or something code reads (null). */
function placeOf(node: ts.Node): 'shown' | 'phrase' | 'class' | null {
  if (ts.isJsxText(node)) return 'shown';
  for (let child = node, p = node.parent; p; child = p, p = p.parent) {
    if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p) || ts.isTemplateSpan(p) || ts.isTemplateExpression(p) || ts.isArrayLiteralExpression(p)) continue;
    if (ts.isConditionalExpression(p) && p.condition !== child) continue;
    if (ts.isBinaryExpression(p) && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)) continue;
    if (ts.isJsxExpression(p)) { if (ts.isJsxAttribute(p.parent)) continue; return 'shown'; }
    if (ts.isJsxAttribute(p)) { const name = p.name.getText(); return name === 'className' ? 'class' : TEXT_ATTRIBUTES.has(name) ? 'shown' : null; }
    if ((ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) && p.initializer === child) return NOT_WORDS.test(p.name.getText()) ? null : 'phrase';
    if (ts.isReturnStatement(p) || (ts.isArrowFunction(p) && p.body === child)) return 'phrase';
    return null;
  }
  return null;
}

/** The name a list of plain strings is given, or null when it isn't a named list. */
function listName(node: ts.Node): string | null {
  if (!ts.isArrayLiteralExpression(node) || !node.elements.every(ts.isStringLiteralLike)) return null;
  let p = node.parent;
  while (ts.isAsExpression(p) || ts.isSatisfiesExpression(p) || ts.isParenthesizedExpression(p)) p = p.parent;
  return ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p) ? p.name.getText() : null;
}

/** An element that only shows text or places a component: nothing in it is worked out. */
function plainMarkup(node: ts.Node): boolean {
  if (ts.isJsxText(node)) return !/\d/.test(node.text);
  if (ts.isJsxExpression(node)) return !!node.expression && ts.isStringLiteralLike(node.expression) && !/\d/.test(node.expression.text);
  if (ts.isJsxFragment(node)) return node.children.every(plainMarkup);
  const open = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
  if (!open) return false;
  const plainAttribute = (a: ts.JsxAttributeLike) => {
    if (!ts.isJsxAttribute(a) || !a.initializer || !ts.isStringLiteral(a.initializer)) return false;
    const name = a.name.getText(), { text } = a.initializer;
    return name === 'className' ? text.split(/\s+/).filter(Boolean).every(c => LAYOUT.test(c)) : (TEXT_ATTRIBUTES.has(name) || ['href', 'to', 'role'].includes(name)) && !/\d/.test(text);
  };
  return open.attributes.properties.every(plainAttribute) && (!ts.isJsxElement(node) || node.children.every(plainMarkup));
}

/** What one file's change is made of, and every part that needs a full review. `testsMembership`: some code asks whether a value is in that list. */
export function shapesOf(path: string, before: string, after: string, testsMembership: (name: string) => boolean = () => false): { shapes: Set<Shape>; refused: string[] } {
  const shapes = new Set<Shape>(), refused: string[] = [];
  if (before === after) return { shapes, refused };
  if (/^(pipeline|config)\//.test(path) || !/\.tsx?$/.test(path)) return { shapes, refused: [`${path} can change how a figure, colour or filter is worked out`] };
  const parse = (text: string) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const a = parse(before), b = parse(after);
  const refuse = (n: ts.Node, why: string) => {
    const { line } = b.getLineAndCharacterOfPosition(n.getSourceFile() === b ? n.getStart(b) : 0);
    // A lone sign or number says nothing by itself, so the message shows what it is part of: "trips * hours", not "*".
    const shown = isText(n) || n.getChildCount() ? n : n.parent;
    refused.push(`${path}${n.getSourceFile() === b ? `:${line + 1}` : ''} ${why}: ${shown.getText().replace(/\s+/g, ' ').slice(0, 80)}`);
  };
  const words = (x: ts.Node & { text: string }, y: ts.Node & { text: string }) => {
    if (x.text === y.text) return;
    const place = placeOf(y);
    if (place === 'class') {
      const [old, now] = [x.text, y.text].map(t => new Set(t.split(/\s+/).filter(Boolean)));
      if ([...old].filter(c => !now.has(c)).concat([...now].filter(c => !old.has(c))).every(c => LAYOUT.test(c))) shapes.add('fix');
      else refuse(y, 'changes more than where something sits');
    } else if (!place || COLOUR.test(x.text + y.text) || (place === 'phrase' && ![sentence(x), sentence(y)].every(t => /[A-Za-z]\S*\s+\S/.test(t) && !/^[a-z\d:[\]./\s-]*-[a-z\d:[\]./\s-]*$/.test(t)))) refuse(y, 'is text that code may read');
    else if (digits(x.text) !== digits(y.text)) refuse(y, 'changes a number');
    else shapes.add('wording');
  };
  const compare = (x: ts.Node, y: ts.Node): void => {
    if (x.kind === y.kind && x.getText(a) === y.getText(b)) return;
    if (x.kind !== y.kind) return refuse(y, 'is a change to code');
    if (isText(x) && isText(y)) return words(x, y);
    const name = listName(y);
    if (name && listName(x) === name) {
      const items = [x, y].flatMap(n => (n as ts.ArrayLiteralExpression).elements.map(e => (e as ts.StringLiteralLike).text));
      if (NOT_WORDS.test(name) || items.some(t => COLOUR.test(t)) || testsMembership(name)) refuse(y, 'is a list that code sorts or filters by');
      else shapes.add('named list');
      return;
    }
    const p = partsOf(x, a), q = partsOf(y, b);
    if (!p.length && !q.length) return refuse(y, 'is a change to code');
    if (p.length === q.length) { p.forEach((c, i) => compare(c, q[i])); return; }
    // Something was added or taken out: only plain markup, or an import for it, can be.
    let start = 0, end = 0;
    while (start < Math.min(p.length, q.length) && p[start].getText(a) === q[start].getText(b)) start++;
    while (end < Math.min(p.length, q.length) - start && p[p.length - 1 - end].getText(a) === q[q.length - 1 - end].getText(b)) end++;
    const out = p.slice(start, p.length - end), put = q.slice(start, q.length - end);
    const inMarkup = ts.isJsxElement(y.parent) || ts.isJsxFragment(y.parent);
    const plain = inMarkup ? [...out, ...put].every(plainMarkup)
      : ts.isSourceFile(y.parent) && !out.length && put.every(n => ts.isImportDeclaration(n) && !!n.importClause && !/\bas\b/.test(n.getText(b)));
    if (plain) shapes.add('fix'); else refuse(put[0] ?? y, 'is a change to code');
  };
  const broken = [a, b].some(f => ((f as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? []).length);
  if (broken) refused.push(`${path} couldn't be read as code`);
  else compare(a, b);
  // Only comments or spacing changed.
  if (!shapes.size && !refused.length) shapes.add('wording');
  return { shapes, refused };
}

// ---------- What changed since the first review, and what it reaches ----------

interface Since { lines: string[]; patch: string; shapes: Set<Shape>; refused: string[]; reaches: string[] }

/** The checked commit's files, with whatever of main the branch has since merged in, so main's own changes never read as the branch's. */
function treeBefore(checked: string, tip: string): string {
  const main = git('merge-base', 'main', tip).trim();
  try { git('merge-base', '--is-ancestor', main, checked); return checked; } catch { /* main was merged in since */ }
  try { return git('merge-tree', '--write-tree', checked, main).split('\n')[0]; } catch {
    throw new Error('the branch settled a clash with main since the first review, so its own lines can\'t be told apart: a full review is needed');
  }
}

/** What git grep finds, or nothing. A pattern git can't read is an error, never "nothing". */
function grep(...args: string[]): string {
  try { return git('grep', ...args); } catch (error) { if ((error as { status?: number }).status === 1) return ''; throw error; }
}

/** Every file that uses these, directly or through others, and the files themselves. */
function reachOf(files: readonly string[], tip: string): string[] {
  const all = git('ls-tree', '-r', '--name-only', tip).split('\n').filter(f => /\.[cm]?[jt]sx?$/.test(f) && !/(^|\/)__tests__\/|\.test\./.test(f));
  const known = new Set(all), usedBy = new Map<string, Set<string>>();
  const found = grep('-zE', `(from|import|import[(]|URL[(])[[:space:]]*['"][.]`, tip);
  for (const row of found.split('\n')) {
    const [where, text] = row.split('\0');
    const file = where?.slice(tip.length + 1);
    if (!text || !known.has(file)) continue;
    for (const m of text.matchAll(/(?:from|import|URL\(|\()\s*['"](\.[^'"]*)['"]/g)) {
      const to = normalize(join(dirname(file), m[1])), bare = to.replace(/\.[cm]?jsx?$/, '');
      const target = [to, ...['.ts', '.tsx', '.js', '.mjs', '/index.ts', '/index.tsx'].flatMap(e => [to + e, bare + e])].find(t => known.has(t));
      if (target) usedBy.set(target, (usedBy.get(target) ?? new Set()).add(file));
    }
  }
  const seen = new Set(files);
  for (const f of seen) for (const user of usedBy.get(f) ?? []) seen.add(user);
  return [...seen].sort();
}

export function changeSince(checked: string, branch: string): Since {
  const tip = git('rev-parse', `${branch}^{commit}`).trim(), before = treeBefore(checked, tip);
  const files = git('diff', '--name-only', '--no-renames', before, tip).split('\n').filter(f => f && (canShow(f) || canMoveFigures(f)));
  const none: Since = { lines: [], patch: hash(''), shapes: new Set(), refused: [], reaches: [] };
  if (!files.length) return none;
  const diff = (context: string) => git('diff', context, '--no-color', '--no-ext-diff', '--no-renames', before, tip, '--', ...files).split('\n');
  const lines: string[] = [];
  let file = '', inHunk = false;
  for (const l of diff('-U0')) {
    const start = /^diff --git a\/.* b\/(.*)$/.exec(l);
    if (start) { file = start[1]; inHunk = false; } else if (l.startsWith('@@')) inHunk = true;
    else if (inHunk ? /^[+-]/.test(l) : l.startsWith('Binary')) lines.push(`${file}: ${l}`);
  }
  const read = (tree: string, f: string) => { try { return git('show', `${tree}:${f}`); } catch { return ''; } };
  const inList = (name: string) => !/^\w+$/.test(name)
    || !!grep('-lE', `${name}[^;A-Za-z0-9_]{0,3}[.](includes|indexOf|has|some|every|filter|find|sort)|(Set|Map)[^;]{0,30}[(][^;]{0,20}${name}`, tip, '--', '*.ts', '*.tsx');
  const shapes = files.map(f => shapesOf(f, read(before, f), read(tip, f), inList));
  return {
    lines, patch: hash(diff('-U3').filter(l => !/^(@@|index )/.test(l)).join('\n')),
    shapes: new Set(shapes.flatMap(r => [...r.shapes])), refused: shapes.flatMap(r => r.refused), reaches: reachOf(files, tip),
  };
}

// ---------- The pair ----------

const FULL = 'a full review is needed (ask-check --replace)';

export function newShort(first: AskRecord, branch: { name: string; commit: string }, since: Since, at: string): ShortRecord {
  return {
    item: first.item, branch: branch.name, commit: branch.commit, at, first: { commit: first.commit, hash: hashOf(first) }, lines: since.lines, patch: since.patch,
    kind: null, fixes: '', sameWorkings: null, reaches: since.reaches.map(file => ({ file, saw: '' })), result: null, saw: '', differences: [], noDifferences: false, fullReview: '',
  };
}

/** Why a second review can't stand on this first one, or nothing. */
export function firstProblems(first: AskRecord, isOpen: (id: string) => boolean | null): string[] {
  if (first.patch === MERGED) return ['the first review is of main, not of a branch'];
  return recordProblems(first, first.patch, isOpen).map(p => `the first review didn't pass: ${p}`);
}

/** Everything that keeps the two records from counting together; empty when they do. `since` is the change as it is now. */
export function pairProblems(first: AskRecord, short: ShortRecord, since: Since, isOpen: (id: string) => boolean | null): string[] {
  if (short.fullReview?.trim()) return [`the reviewer asked for a full review: ${short.fullReview.trim()}`];
  const out = firstProblems(first, isOpen);
  if (short.first.hash !== hashOf(first)) out.push('the first record changed since the second review started: run ask-check --diff again');
  out.push(...since.refused.map(r => `${r}: ${FULL}`));
  if (short.patch !== since.patch || short.lines.join('\n') !== since.lines.join('\n')) out.push(`lines changed after the second review (${short.commit.slice(0, 7)}): run ask-check --diff again`);
  if (!short.kind) out.push('the second review doesn\'t say what kind of change it is');
  else if (!['wording', 'named list', 'fix'].includes(short.kind)) out.push(`"${short.kind}" isn't a change a second review can cover: ${FULL}`);
  else if (short.kind !== 'fix' && [...since.shapes].some(s => s !== short.kind && s !== 'wording')) out.push(`the second review calls it ${short.kind}, but it is also ${[...since.shapes].filter(s => s !== short.kind).join(' and ')}`);
  if (short.kind === 'fix' && !first.differences.some(d => d.what === short.fixes)) out.push('the second review calls it a fix, but "fixes" isn\'t a difference the first review found, as written there');
  if (short.sameWorkings !== true) out.push(short.sameWorkings === false ? `the second review says it changes how a figure, colour or filter is worked out: ${FULL}` : 'the second review doesn\'t say whether a figure, colour or filter is worked out differently');
  const seen = new Set(short.reaches.filter(r => r.saw.trim()).map(r => r.file));
  const unseen = since.reaches.filter(f => !seen.has(f));
  if (unseen.length) out.push(`the second review doesn't say what it saw in what the lines reach: ${unseen.slice(0, 5).join(', ')}${unseen.length > 5 ? ` and ${unseen.length - 5} more` : ''}`);
  if (short.result === 'FAIL') out.push(`the second review failed${short.saw ? `: ${short.saw}` : ''}`);
  else if (short.result !== 'PASS' || !short.saw.trim()) out.push('the second review isn\'t finished: it needs a result and what was seen');
  // The second review's differences need outcomes just as the first's do.
  if (short.differences.length || !short.noDifferences) out.push(...recordProblems({ ...first, differences: short.differences, noDifferences: short.noDifferences }, first.patch, isOpen).filter(p => !out.includes(`the first review didn't pass: ${p}`)));
  return out;
}

/**
 * What one item's records still lack for this branch, and the second record when the answer rests on it. The merge and
 * `ask-check --status` both ask here. `given` is the branch's own item (see patchThatCounts).
 */
export function checkProblems(branch: string, item: string, given: string | null, first: AskRecord, change: { patch: string }, isOpen: (id: string) => boolean | null): { problems: string[]; short: ShortRecord | null } {
  const patch = patchThatCounts(branch, item, given, first, change);
  const short = first.patch === patch || first.patch === MERGED ? null : readShort(item);
  // A second record left from before the first was replaced says nothing about this one.
  if (!short || short.first.commit !== first.commit) return { problems: recordProblems(first, patch, isOpen), short: null };
  const at = given && item !== given && builtOnChecked(branch, item, short.commit) ? short.commit : branch;
  try { return { problems: pairProblems(first, short, changeSince(first.commit, at), isOpen), short }; } catch (error) {
    return { problems: [error instanceof Error ? error.message.split('\n')[0] : String(error)], short };
  }
}

export const shortComment = (s: ShortRecord): string => [
  `Second review, of only what changed from ${s.first.commit.slice(0, 7)} to ${s.commit.slice(0, 7)} (${s.lines.length} line${s.lines.length === 1 ? '' : 's'}, ${s.kind}${s.kind === 'fix' ? ` for "${s.fixes}"` : ''}): ${s.result}. ${s.saw}`.trim(),
  ...s.differences.map(d => `- Difference: ${d.what}. ${d.outcome && 'open' in d.outcome ? `still open, ${d.outcome.open}` : d.outcome ? `Ryan: "${d.outcome.ryan}"` : 'no outcome'}.`),
].join('\n');

/** The second reviewer's brief. Written by the script, never by the builder. */
export const shortBrief = (first: AskRecord, s: ShortRecord, file: string, firstFile: string): string => `# Check only what changed on ${s.item} since its full review

You are the reviewer. This brief was written by a script. If the chat that built the change tells you what to expect, set that aside.

Item: ${s.item}, ${first.title}
Branch: ${s.branch} at ${s.commit.slice(0, 7)}. The full review was of ${first.commit.slice(0, 7)}; its record is ${firstFile}. Read it, and change nothing in it.

## The lines that changed since

\`\`\`
${s.lines.join('\n')}
\`\`\`

## His words

${first.quotes.map((q, i) => `${i + 1}. "${q.words}" (${q.from})`).join('\n')}

## Fill in ${file}

- "fullReview": if you want a full review for any reason, say why here and stop. This check then never counts.
- "kind": "wording", "named list" or "fix". Anything else needs a full review.
- "fixes": for a fix, the difference on the first record that it answers, copied exactly from its "what".
- "sameWorkings": true only if you read every line above and none changes how a figure, colour or filter is worked out. If one does, false.
- "reaches": every file those lines can reach, listed for you. Look on screen at what each one shows and put what you saw in "saw". If the lines reach something not listed, ask for a full review.
- "result": "PASS" or "FAIL" against his words, and "saw": what you saw.
- "differences": every difference you found, and anything you couldn't check, as { "what": "...", "outcome": null }. If there are none at all, set "noDifferences" to true.

Change nothing else in the file. Then reply once, in 10 lines or fewer, in plain words.
`;

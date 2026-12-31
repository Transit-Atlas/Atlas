/**
 * CIV-4412 (Ryan, 2026-12-07, "You decide then"; option 1, step 1): look a rule, a shared value or one of Ryan's past
 * answers up before asking him or building a copy. A plain word search over the places those live: the decision log and
 * topic rules, the rules repo (~/Developer/Agents), every chat's memory folder, shared values (each exported constant with
 * the note above it), the GitHub issue titles, the Linear bug titles (CIV-7185), the copy of Linear answers and the local Atlas-Internal clone's
 * studies (CIV-4855) when present. Each hit gives the
 * source file:line (or issue / item ID) and the line itself, so a chat quotes his words rather than paraphrasing them.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { ATLAS_INTERNAL_HOME_PATH, atlasInternalDir } from '../lib/atlasInternal';
import { deciderByLine } from './decidedBy';
import { scopeByLine } from './ruleScope';
import { statusByLine } from './ruleStatus';

export type SourceKind = 'rules' | 'decisions' | 'docs' | 'agents' | 'memory' | 'shared' | 'issues' | 'bugs' | 'linear';

/** `scope`: for a line of a settled rule, what its rule covers; null when the rule doesn't state it (CIV-7185). */
export interface Chunk { kind: SourceKind; file: string; line: number; text: string; scope?: string | null; /** Whether the rule's fix is on main, where it says (CIV-7396). */ status?: string[]; /** For a line of the decision log, who made that decision (CIV-7759). */ decider?: string }
export interface Hit extends Chunk { score: number }

/** Source weights: a settled rule outranks the log that records it, which outranks notes and titles. */
const KIND_WEIGHT: Record<SourceKind, number> = { rules: 0.3, decisions: 0.2, agents: 0.2, memory: 0.15, linear: 0.15, shared: 0.1, docs: 0.05, issues: 0.05, bugs: 0.05 };

const STOP = new Set('a an and are as at be by for from has have i in is it its of on or so that the this to was we were what when where which who why will with how does do did should would can could not no our your you my me us they them their there then than too very just also into out up about if but all any each one only own same some such'.split(' '));

/** A word's stem for matching: lower case, letters and digits only, common endings off. */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const end of ['ing', 'ed', 'es', 'ly', 's']) if (w.length > end.length + 3 && w.endsWith(end)) { w = w.slice(0, -end.length); break; }
  return w;
}

/** The query's words. A hyphen splits one, as it does in a line's words, so "Bee-Line" finds "Bee-Line" (CIV-7185). */
export const termsOf = (q: string): string[] => [...new Set(q.split(/[\s-]+/).map(stem).filter(w => w.length > 1 && !STOP.has(w)))];

const lineStems = (text: string): string[] => text.split(/[^A-Za-z0-9]+/).filter(Boolean).map(stem);

/** How well one chunk answers the query: the share of its words found, the whole phrase as a bonus, the source's weight. */
export function scoreChunk(c: Chunk, query: string, terms = termsOf(query)): number {
  if (!terms.length) return 0;
  const words = lineStems(c.text);
  const has = (t: string) => words.some(w => w === t || (t.length >= 4 && w.startsWith(t)) || (w.length >= 4 && t.startsWith(w) && t.length - w.length <= 2));
  const found = terms.filter(has).length;
  const need = terms.length <= 2 ? terms.length : Math.ceil(terms.length * 0.6);
  if (found < need) return 0;
  const phrase = c.text.toLowerCase().includes(query.toLowerCase().trim()) ? 1 : 0;
  // Ryan's words are usually quoted: a hit inside quotes ranks a little higher.
  const quoted = /["“][^"”]{8,}["”]/.test(c.text) ? 0.1 : 0;
  return found / terms.length + phrase + KIND_WEIGHT[c.kind] + quoted;
}

export function search(chunks: readonly Chunk[], query: string, limit = 8): Hit[] {
  const terms = termsOf(query);
  return chunks.map(c => ({ ...c, score: scoreChunk(c, query, terms) })).filter(h => h.score > 0)
    .sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.line - b.line).slice(0, limit);
}

/** A markdown file's lines as chunks (blank lines and fences skipped). */
export function markdownChunks(kind: SourceKind, file: string, text: string): Chunk[] {
  return text.split('\n').map((t, i) => ({ kind, file, line: i + 1, text: t.trim() })).filter(c => c.text.length > 3 && !c.text.startsWith('```'));
}

/** A month's decision log, each line with who made that decision. */
function decisionChunks(file: string, text: string): Chunk[] {
  const by = deciderByLine(text);
  return markdownChunks('decisions', file, text).map(c => by.has(c.line) ? { ...c, decider: by.get(c.line) } : c);
}

/** A topic file's lines, each with its rule's scope. */
export function ruleChunks(file: string, text: string): Chunk[] {
  const scopes = scopeByLine(text), statuses = statusByLine(text);
  return markdownChunks('rules', file, text).map(c => scopes.has(c.line) ? { ...c, scope: scopes.get(c.line), ...(statuses.has(c.line) ? { status: statuses.get(c.line) } : {}) } : c);
}

/** Each exported constant or function of a shared/ file with the note above it, as one chunk at the export's line. */
export function sharedChunks(file: string, text: string): Chunk[] {
  const lines = text.split('\n');
  const out: Chunk[] = [];
  lines.forEach((l, i) => {
    const m = /^export (?:const|function|type|interface|async function) ([A-Za-z0-9_]+)/.exec(l);
    if (!m) return;
    const note: string[] = [];
    for (let j = i - 1; j >= 0 && /^\s*(\/\*\*|\*|\*\/|\/\/)/.test(lines[j]); j--) note.unshift(lines[j].replace(/^\s*(\/\*\*|\*\/|\*|\/\/)\s?/, ''));
    out.push({ kind: 'shared', file, line: i + 1, text: `${m[1]}: ${note.join(' ').replace(/\s+/g, ' ').trim()} ${l.trim()}`.slice(0, 600) });
  });
  return out;
}

const walk = (dir: string, keep: (f: string) => boolean, out: string[] = []): string[] => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.git')) continue;
    const p = join(dir, name);
    const s = statSync(p, { throwIfNoEntry: false });
    if (!s) continue;
    if (s.isDirectory()) walk(p, keep, out);
    else if (keep(p)) out.push(p);
  }
  return out;
};

/** Where the cached copies live (GitHub issue titles, Linear bugs and answers), outside git. findRuleFresh.ts keeps them current. */
const cacheDir = (home = homedir()): string => join(home, '.cache', 'atlas-find-rule');
export const issuesFile = (home?: string): string => join(cacheDir(home), 'github-issues.json');
export const linearBugsFile = (home?: string): string => join(cacheDir(home), 'linear-bugs.json');
export const linearAnswersFile = (home?: string): string => join(cacheDir(home), 'linear-answers.json');

/**
 * CIV-4855: every test write-up (pipeline studies, decision reads, MCP rounds) lives in the private Transit-Atlas/Atlas-Internal repo; find-rule reads
 * them from its clone here (`gh repo clone Transit-Atlas/Atlas-Internal` in ~/Developer/Code/Platforms). Skipped when absent.
 */
export const ATLAS_INTERNAL_DIR = ATLAS_INTERNAL_HOME_PATH;
export const ATLAS_INTERNAL_STUDIES = ['studies'];

/** The issue titles as chunks; none when the copy is missing. A copy that doesn't read is deleted, so the next run fetches it again (CIV-6663). */
export function issueChunks(file = issuesFile()): Chunk[] {
  if (!existsSync(file)) return [];
  let issues: Array<{ number: number; title: string; state: string }>;
  try { issues = JSON.parse(readFileSync(file, 'utf8')); } catch {
    rmSync(file, { force: true });
    console.error('find-rule: the copy of the GitHub issue titles was damaged, so it was deleted and no issues were searched. The next run fetches it again.');
    return [];
  }
  return issues.map(i => ({ kind: 'issues', file: `#${i.number}`, line: 0, text: `${i.title} (${i.state.toLowerCase()})` }));
}

/** One Linear bug in the copy refreshLinearBugs keeps (findRuleBugs.ts, CIV-7185). */
export interface LinearBug { identifier: string; title: string; state: string }

/** The bug titles as chunks; none when the copy is missing. A damaged copy is deleted, so the next run fetches it again. */
export function linearBugChunks(home = homedir()): Chunk[] {
  const file = linearBugsFile(home);
  if (!existsSync(file)) return [];
  let bugs: LinearBug[];
  try { bugs = JSON.parse(readFileSync(file, 'utf8')); } catch {
    rmSync(file, { force: true });
    console.error('find-rule: the copy of the Linear bug titles was damaged, so it was deleted and no Linear bugs were searched. The next run fetches it again.');
    return [];
  }
  return bugs.map(b => ({ kind: 'bugs', file: b.identifier, line: 0, text: `${b.title} (${b.state})` }));
}

/** One comment that records Ryan's answer, in the copy refreshLinearAnswers keeps (findRuleLinear.ts). */
export interface LinearAnswer { id: string; createdAt: string; text: string }

/** Ryan's answers as chunks, newest first, each at its line in the copy; none when the copy is missing. A damaged copy is deleted, so the next run fetches it again. */
export function linearAnswerChunks(home = homedir()): Chunk[] {
  const file = linearAnswersFile(home);
  if (!existsSync(file)) return [];
  let answers: LinearAnswer[];
  try { answers = JSON.parse(readFileSync(file, 'utf8')); } catch {
    rmSync(file, { force: true });
    console.error("find-rule: the copy of Ryan's Linear answers was damaged, so it was deleted and none were searched. The next run fetches it again.");
    return [];
  }
  return answers.map((a, i) => ({ kind: 'linear', file: file.replace(home, '~'), line: i + 1, text: a.text }));
}

/** Every source on this Mac, read fresh each run (a few MB of text; well under a second). */
export function loadChunks(repo: string, home = homedir()): Chunk[] {
  const chunks: Chunk[] = [];
  const show = (p: string) => p.startsWith(repo) ? relative(repo, p) : p.replace(home, '~');
  const md = (p: string) => p.endsWith('.md');
  // CIV-4572: DECISIONS and the docs live in Atlas-Internal; the few docs that stay here (legal, generated) are read too.
  const internal = atlasInternalDir(home === homedir() ? undefined : home);
  for (const f of walk(join(internal, 'docs/product/decisions'), md)) {
    const text = readFileSync(f, 'utf8');
    chunks.push(.../\/rules-[^/]+\.md$/.test(f) ? ruleChunks(show(f), text) : f.endsWith('DECISIONS.md') ? markdownChunks('rules', show(f), text) : decisionChunks(show(f), text));
  }
  for (const root of [join(internal, 'docs'), join(repo, 'docs')]) for (const f of walk(root, p => md(p) && !p.includes('/docs/product/decisions/'))) chunks.push(...markdownChunks('docs', show(f), readFileSync(f, 'utf8')));
  for (const dir of ATLAS_INTERNAL_STUDIES) for (const f of walk(join(internal, dir), md)) chunks.push(...markdownChunks('docs', show(f), readFileSync(f, 'utf8')));
  for (const f of walk(join(home, 'Developer/Agents'), md)) chunks.push(...markdownChunks(f.includes('/memory/') ? 'memory' : 'agents', show(f), readFileSync(f, 'utf8')));
  const projects = join(home, '.claude/projects');
  if (existsSync(projects)) for (const p of readdirSync(projects)) {
    if (!/Atlas|Agents/.test(p)) continue;
    for (const f of walk(join(projects, p, 'memory'), md)) chunks.push(...markdownChunks('memory', show(f), readFileSync(f, 'utf8')));
  }
  for (const f of walk(join(repo, 'shared'), p => p.endsWith('.ts') && !p.includes('__tests__') && !p.endsWith('.test.ts'))) chunks.push(...sharedChunks(show(f), readFileSync(f, 'utf8')));
  chunks.push(...issueChunks(issuesFile(home)));
  chunks.push(...linearBugChunks(home));
  chunks.push(...linearAnswerChunks(home));
  return chunks;
}

/** One hit as a chat reads it: where, then the words (cut around the first quote when long). */
export function hitLine(h: Hit, width = 240): string {
  const where = h.line ? `${h.file}:${h.line}` : h.file;
  let t = h.text;
  if (t.length > width) { const q = Math.max(0, t.search(/["“]/) - 40); t = (q ? '…' : '') + t.slice(q, q + width) + '…'; }
  return `${where}  [${h.kind}]  ${t}`;
}

/** A hit's lines: a settled rule's scope goes under it, so nobody applies the rule wider or narrower than it was set, and whether its fix is on main. */
export const hitLines = (h: Hit): string[] => h.decider !== undefined ? [hitLine(h), `   Decided by: ${h.decider}`] : h.scope === undefined ? [hitLine(h)] : [hitLine(h), `   Scope: ${h.scope ?? 'not stated'}`, ...(h.status ?? []).map(s => `   Status: ${s}`)];

/** The most Linear bugs a run lists. */
const BUGS_SHOWN = 8;

/**
 * What a run prints: the hits, then the Linear bugs whose titles match, in a list of their own (CIV-7185): in one list,
 * eight rules that share the words hid the bug being looked for. A failed refresh of the bugs is said first.
 */
export function runLines(chunks: readonly Chunk[], query: string, limit: number, bugsWarning: string | null): { lines: string[]; results: number } {
  const hits = search(chunks.filter(c => c.kind !== 'bugs'), query, limit);
  const bugs = search(chunks.filter(c => c.kind === 'bugs'), query, Infinity);
  const shown = bugs.slice(0, BUGS_SHOWN);
  const count = bugs.length > shown.length ? `${bugs.length} match, the closest ${shown.length}` : `${bugs.length}`;
  const lines = [
    ...(bugsWarning ? [bugsWarning] : []),
    ...(hits.length ? hits.flatMap(hitLines) : [`No rule, value or past answer found for "${query}". Try fewer or other words; if it isn't written down, ask (and log the answer).`]),
    ...(bugsWarning && !bugs.length ? [] : [bugs.length ? `Linear bugs, open and closed (${count}):` : 'Linear bugs, open and closed: none match.']),
    ...shown.map(h => hitLine(h)),
  ];
  return { lines, results: hits.length + shown.length };
}

/**
 * The bugs closest to a new one's title, GitHub's and Linear's together (CIV-7185 part 4). A whole title shares only some of
 * its words with an earlier one, so this ranks by the words they share, a rare word ("Cresskill") counting for more than a
 * common one ("card"), instead of asking for most of them. At least two words, or the only one given, must match.
 */
function closestBugs(chunks: readonly Chunk[], title: string, limit = BUGS_SHOWN): Hit[] {
  const terms = termsOf(title);
  const bugs = chunks.filter(c => c.kind === 'bugs' || c.kind === 'issues').map(c => ({ c, words: new Set(lineStems(c.text)) }));
  const weight = new Map(terms.map(t => [t, Math.log((bugs.length + 1) / (bugs.filter(b => b.words.has(t)).length + 1))]));
  return bugs.map(({ c, words }) => {
    const shared = terms.filter(t => words.has(t));
    return { ...c, score: shared.length < Math.min(2, terms.length) ? 0 : shared.reduce((sum, t) => sum + weight.get(t)!, 0) };
  }).filter(h => h.score > 0).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file)).slice(0, limit);
}

/** What a search before filing prints. A tracker that couldn't be read is said first, and then "none" is never claimed. */
export function filingLines(chunks: readonly Chunk[], title: string, warnings: readonly string[]): { lines: string[]; results: number } {
  const hits = closestBugs(chunks, title);
  const none = warnings.length ? "Couldn't check every tracker, so an earlier bug like this may exist. Try again before you file." : 'No earlier bug shares its words.';
  return { lines: [...warnings, ...(hits.length ? ['The closest earlier bugs, open and closed. If one is the same, add to it instead of filing:', ...hits.map(h => hitLine(h))] : [none])], results: hits.length };
}

/**
 * CIV-7417: which closed items still have work that never reached main. The merge check reads one branch; nothing read an
 * item when it was closed, so CIV-4927 and CIV-5488 were closed on December 21 with a commit left on a branch or a tag.
 * Pure parts here; closed-unmerged.ts reads git and Linear.
 */

import { createHash } from 'node:crypto';

export interface BranchCommit { sha: string; at: number; subject: string; body: string; files: string[]; added: string[] }
export interface ItemWork { sha: string; subject: string; at: number; missing: number; added: number; files: string[] }

const ID = /\bCIV-\d+\b/g;
/** A body line that says the commit does part of another item too ("Also: CIV-4927, the Connect line…"). */
const ALSO = /^(?:Also|Fixes|Closes|Part of|Finishes)\b/i;

/** The items a commit is work for: every one in its subject, and in a body line that says so. A mention elsewhere isn't work. */
export function itemsNamed(subject: string, body: string): string[] {
  const from = [subject, ...body.split('\n').filter(l => ALSO.test(l.trim()))];
  return [...new Set(from.flatMap(l => l.match(ID) ?? []))];
}

/** A commit that was never meant for main: a study, a trial, a fallback. */
export const NOT_FOR_MAIN = /\bstud(?:y|ies)\b|\bnot for (?:merge|main)\b|\bread-only, not\b/i;

/** A line worth comparing: not blank, and not one that any file has (a bracket, an import's end). */
export const lineKey = (line: string): string | null => {
  const t = line.trim().replace(/\s+/g, ' ');
  return t.length >= 12 && /[a-z]{3}/i.test(t) ? t : null;
};

/** Files whose lines say nothing about unfinished work: generated answers, data and the changelog. */
export const SKIPPED = /\.(json|geojson|gz|txt|csv|tsv|jsonl|svg|html\.snap|snap)$|^mcp\/gate\/pins\/|(^|\/)CHANGELOG|package-lock/;

/**
 * The commit's lines main never had. A cherry-picked commit has another SHA and a commit brought over by hand another
 * patch, so lines are compared, not commits.
 */
export function missingLines(commit: BranchCommit, everOnMain: ReadonlySet<string>): string[] {
  return [...new Set(commit.added)].filter(l => !everOnMain.has(l));
}

/** Under five lines, or under a quarter of the commit, is mostly a line reworded on its way to main. Listed by number only. */
export const isSmall = (w: Pick<ItemWork, 'missing' | 'added'>): boolean => w.missing < 5 || w.missing * 4 < w.added;

/** The work each item still has off main, largest first; a commit with nothing missing is left out. */
export function workOffMain(commits: readonly BranchCommit[], everOnMain: ReadonlySet<string>): Map<string, ItemWork[]> {
  const out = new Map<string, ItemWork[]>();
  for (const c of commits) {
    if (NOT_FOR_MAIN.test(c.subject)) continue;
    const missing = missingLines(c, everOnMain).length;
    if (!missing) continue;
    for (const id of itemsNamed(c.subject, c.body)) {
      const list = out.get(id) ?? [];
      // The same change on two branches is one piece of work.
      if (!list.some(w => w.subject === c.subject && w.missing === missing)) list.push({ sha: c.sha, subject: c.subject, at: c.at, missing, added: new Set(c.added).size, files: c.files });
      out.set(id, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.missing - a.missing);
  return out;
}

const LEFT = /\b(?:still (?:to do|to come|open|left|waiting|missing|needs?|outstanding|has to|have to)|left to do|what(?:'|’)?s left|(?:not|isn(?:'|’)t|aren(?:'|’)t|never|nothing) (?:yet )?(?:been )?(?:done|merged|built|shipped|finished|live yet|on main)|not yet|waiting (?:on|for)|waits (?:on|for)|unfinished|to follow|remaining|remains (?:open|to))\b/i;

/** The stock line an item is closed with ("Fixed by Claude 462c711 (on origin/main).", a merge note, a bare link). It never says what is left. */
const STOCK = /^\s*(?:\*\*)?(?:Fixed by|Merged|GitHub: http|Ready to Ship|Live on)/i;

/** The newest comment that says something about the work: CIV-5488's "still open" sat under two stock lines when it was closed. */
export function lastWord<T extends { body: string; createdAt: string }>(comments: readonly T[], end: Date): T | null {
  return comments.filter(c => new Date(c.createdAt) <= end && !(STOCK.test(c.body) && c.body.length < 300))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** When each item last reached main, from main's log ("<unix time>\0<subject>" a line, merges included). Bringing main into a branch isn't arriving. */
export function reachedMain(log: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const line of log.split('\n')) {
    const [at, subject = ''] = line.split('\0');
    if (/^Merge (?:main|origin\/main|remote-tracking branch)\b/.test(subject)) continue;
    for (const id of subject.match(ID) ?? []) out.set(id, Math.max(out.get(id) ?? 0, Number(at)));
  }
  return out;
}

/** The sentence of a closing comment that says something is left, or null. */
export function saysLeft(comment: string): string | null {
  const plain = comment.replace(/```[\s\S]*?```/g, ' ').replace(/<issue [^>]*label="([^"]+)"[^>]*\/>/g, '$1')
    .replace(/^\s*\d+\.\s*(?:Yes|No|Not yet)\b.*$/gim, ' '); // an option Ryan was offered, not an answer
  for (const s of plain.split(/(?<=[.!?])\s+|\n+/)) if (LEFT.test(s)) return s.trim().slice(0, 220);
  return null;
}

export interface ReportRow { id: string; title: string; off: ItemWork[]; left: string | null }
export interface ReportLine { key: string; text: string }

/** One line per piece of work and per closing comment, each with the key that clears it. The few-line leftovers stay in the full list. */
export function reportLines(rows: readonly ReportRow[]): ReportLine[] {
  return rows.flatMap(r => [
    ...r.off.filter(w => !isSmall(w)).map(w => ({ key: `${r.id} ${w.sha.slice(0, 10)}`, text: `${w.missing} of ${w.added} lines not on main: ${w.subject.slice(0, 100)}` })),
    ...(r.left ? [{ key: `${r.id} note-${createHash('sha256').update(r.left).digest('hex').slice(0, 6)}`, text: `last comment: ${r.left}` }] : []),
  ]);
}

/** A one-off study workflow's item, from its file name: "study-civ5312-ttc.yml" is CIV-5312. */
export const workflowItem = (file: string): number | null => Number(/\d{3,5}/.exec(file)?.[0]) || null;

/**
 * Workflows still switched on at GitHub with no file on main (pushed once from a branch or a tag) whose item is closed (CIV-7649:
 * ten were left on). One whose name has no item number is listed too, since nothing can say it is finished.
 */
export function finishedWorkflows(active: readonly string[], onMain: ReadonlySet<string>, open: ReadonlySet<number>): ReportLine[] {
  return active.filter(f => !onMain.has(f)).flatMap(file => {
    const item = workflowItem(file);
    if (item != null && open.has(item)) return [];
    const why = item == null ? "its name doesn't say which item it's for" : `CIV-${item} is closed`;
    return [{ key: `workflow ${file}`, text: `still on at GitHub with no file on main, and ${why}. To switch it off: gh workflow disable ${file} -R Transit-Atlas/Atlas` }];
  });
}

/** The lines someone has read and cleared: "CIV-5473 f949147bea<tab>why". A line it can't read is an error, or it would clear nothing and say nothing. */
export function readCleared(text: string): Set<string> {
  const out = new Set<string>();
  text.split('\n').forEach((line, i) => {
    if (!line.trim() || line.startsWith('#')) return;
    const m = /^(CIV-\d+ (?:[0-9a-f]{10}|note-[0-9a-f]{6})|workflow \S+)\t+\S.*$/.exec(line);
    if (!m) throw new Error(`Line ${i + 1} of the cleared list isn't "<item> <key>", a tab, then the reason: ${line.slice(0, 80)}`);
    out.add(m[1]);
  });
  return out;
}

/** What to print this time: lines not cleared and not there last time. */
export function sortLines(lines: readonly ReportLine[], last: ReadonlySet<string>, cleared: ReadonlySet<string>): { open: ReportLine[]; fresh: ReportLine[] } {
  const open = lines.filter(l => !cleared.has(l.key));
  return { open, fresh: open.filter(l => !last.has(l.key)) };
}

/**
 * CIV-7417: which closed items still have work that never reached main. The merge check reads one branch; nothing read an
 * item when it was closed, so CIV-4927 and CIV-5488 were closed on December 21 with a commit left on a branch or a tag.
 * Pure parts here; closed-unmerged.ts reads git and Linear.
 */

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

/** The sentence of a closing comment that says something is left, or null. */
export function saysLeft(comment: string): string | null {
  const plain = comment.replace(/```[\s\S]*?```/g, ' ').replace(/<issue [^>]*label="([^"]+)"[^>]*\/>/g, '$1')
    .replace(/^\s*\d+\.\s*(?:Yes|No|Not yet)\b.*$/gim, ' '); // an option Ryan was offered, not an answer
  for (const s of plain.split(/(?<=[.!?])\s+|\n+/)) if (LEFT.test(s)) return s.trim().slice(0, 220);
  return null;
}

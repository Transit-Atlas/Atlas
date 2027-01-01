/**
 * CIV-7396 (Strategy, December 26, 2026): whether each settled rule's fix is on main. A decision's log entry and its rule in
 * Atlas-Internal both hold one line per item, straight after Scope: where there is one:
 *
 *   - Status: CIV-1 not on main yet.                    (or "...yet; built as part of CIV-2.")
 *   - Status: CIV-1 on main since 2026-12-26 (<sha>).   (or "...; shows in agency data built after that.")
 *   - Status: CIV-1 dropped 2026-12-26: <why>.
 *   - Status: CIV-1 nothing to build.                   (the decision leaves Atlas as it is; work still to come is "not on main yet")
 *
 * What a line covers can follow in brackets: "not on main yet (the all-day figure)". CIV-8056: so can a merge that changed nothing on screen,
 * which may be preparation only: "not on main yet (merged <sha> with nothing changed on screen)". Pure, and read by plain node.
 */
import { rulesIn } from './ruleScope.ts';

/** Decisions from this day on need the line; older ones keep what they have. */
export const STATUS_FROM = '2026-12-27';
export const STATUS_HELP = 'add "- Status: CIV-<id> not on main yet." (or "CIV-<id> nothing to build.") after Scope:';

export type StatusState = 'open' | 'on main' | 'dropped' | 'nothing';
const SAID: Record<StatusState, string> = { open: 'not on main', 'on main': 'on main', dropped: 'dropped', nothing: 'nothing to build' };
export interface StatusLine { line: number; /** "CIV-1", "CIV-1 item 2". */ item: string; state: StatusState; date?: string; sha?: string; /** The item this one is built as part of. */ within?: string }

const LINE = /^\s*- Status: (CIV-\d+(?: (?:item|step) \d+)?) (.+)$/;
const OPEN = /^not on main yet(?: \([^)]+\))?(?:; built as part of (CIV-\d+))?\.$/;
const ON_MAIN = /^on main since (\d{4}-\d\d-\d\d) \(([0-9a-f]{7,40})\)(?:; .+)?\.$/;
const DROPPED = /^dropped (\d{4}-\d\d-\d\d): \S.*$/;

export function readStatus(text: string, line = 0): StatusLine | null {
  const m = LINE.exec(text);
  if (!m) return null;
  if (m[2] === 'nothing to build.') return { line, item: m[1], state: 'nothing' };
  const open = OPEN.exec(m[2]), on = ON_MAIN.exec(m[2]), dropped = DROPPED.exec(m[2]);
  if (open) return { line, item: m[1], state: 'open', ...(open[1] ? { within: open[1] } : {}) };
  if (on) return { line, item: m[1], state: 'on main', date: on[1], sha: on[2] };
  return dropped ? { line, item: m[1], state: 'dropped', date: dropped[1] } : null;
}

export const statusLines = (text: string): StatusLine[] => text.split('\n').flatMap((l, i) => readStatus(l, i + 1) ?? []);

/** The blocks that need the line: a log's entries and a topic file's rules decided from STATUS_FROM on. */
function newBlocks(file: string, text: string): Array<{ line: number; lines: string[] }> {
  if (/^rules-/.test(file)) {
    return rulesIn(text).filter(r => r.lines.some(l => /^\s*- Source:/.test(l) && [...l.matchAll(/\((\d{4}-\d\d-\d\d)/g)].some(m => m[1] >= STATUS_FROM)));
  }
  const out: Array<{ line: number; lines: string[] }> = [];
  let inEntry = false;
  text.split('\n').forEach((l, i) => {
    if (/^#{1,3} /.test(l)) {
      const date = /^### (\d{4}-\d\d-\d\d)\b/.exec(l)?.[1];
      inEntry = !!date && date >= STATUS_FROM;
      if (inEntry) out.push({ line: i + 1, lines: [l] });
    } else if (inEntry) out.at(-1)!.lines.push(l);
  });
  return out;
}

/** "<file>:<line> <what is wrong>" for each line written wrongly and each new decision or rule without one. Names no title: they are private. */
export function statusProblems(file: string, text: string): string[] {
  const wrong = text.split('\n').flatMap((l, i) => /^\s*- Status: (?:CIV-|nothing\b)/.test(l) && !readStatus(l) ? [`${file}:${i + 1} has a Status: line that isn't in one of the settled forms (scripts/ops/ruleStatus.ts)`] : []);
  const missing = newBlocks(file, text).filter(b => !b.lines.some(l => /^\s*- Status: (?:CIV-|nothing\b)/.test(l)))
    .map(b => `${file}:${b.line} has no Status: line: ${STATUS_HELP}`);
  return [...wrong, ...missing];
}

/** Every line number of every rule, with that rule's Status: words. Rules with none are left out. */
export function statusByLine(text: string): Map<number, string[]> {
  return new Map(rulesIn(text).flatMap(r => {
    const said = r.lines.flatMap(l => /^\s*- Status:\s*(.+)$/.exec(l)?.[1] ?? []);
    return said.length ? r.lines.map((_, i) => [r.line + i, said] as const) : [];
  }));
}

export interface Merged { items: readonly string[]; date: string; sha: string; /** It changes what a rebuild stores. */ storedData: boolean; /** Every commit in it says it changes nothing on screen. */ quiet?: boolean }

/** Whether every commit says "Visible: no": the merge may only prepare the rule (CIV-7605's first piece just moved functions), or be all of it (CIV-7522). */
export const saysNothingVisible = (bodies: readonly string[]): boolean =>
  bodies.length > 0 && bodies.every(b => /^Visible:\s*no\b/im.test(b) && !/^Visible:\s*yes\b/im.test(b));

/** The text with each open line of a merged item, or of an item built as part of it, saying it is on main; after a quiet merge it stays open and names the merge. */
export function markMerged(text: string, merged: Merged): string {
  return text.split('\n').map(l => {
    const s = readStatus(l);
    if (s?.state !== 'open' || !merged.items.includes(s.within ?? s.item)) return l;
    if (merged.quiet) {
      const kept = /\(([^)]+)\)/.exec(l)?.[1].split('; ').filter(part => !/^merged [0-9a-f]+ with nothing changed on screen$/.test(part)) ?? [];
      return l.replace(/not on main yet(?: \([^)]+\))?/, `not on main yet (${[...kept, `merged ${merged.sha} with nothing changed on screen`].join('; ')})`);
    }
    return `${l.slice(0, l.indexOf('- Status:'))}- Status: ${s.item} on main since ${merged.date} (${merged.sha})${merged.storedData ? '; shows in agency data built after that' : ''}.`;
  }).join('\n');
}

/** Items whose lines disagree: "CIV-1: open at a.md:3, on main at b.md:9". */
export function disagreements(files: ReadonlyArray<{ file: string; lines: readonly StatusLine[] }>): string[] {
  const byItem = new Map<string, Array<{ at: string; state: StatusState }>>();
  for (const { file, lines } of files) for (const s of lines) byItem.set(s.item, [...(byItem.get(s.item) ?? []), { at: `${file}:${s.line}`, state: s.state }]);
  return [...byItem].filter(([, all]) => new Set(all.map(a => a.state)).size > 1)
    .map(([item, all]) => `${item}: ${all.map(a => `${SAID[a.state]} at ${a.at}`).join(', ')}`);
}

/** The items a merge finishes: the one it was made for and those its commits start with, less any it builds only a part of. */
export function itemsFinished(mergeSubject: string, subjects: readonly string[], partOf: readonly string[]): string[] {
  const given = /^Merge .*?\((CIV-\d+)\b/.exec(mergeSubject)?.[1];
  const own = subjects.flatMap(s => /^(CIV-\d+)\b/.exec(s)?.[1] ?? []);
  return [...new Set([...(given ? [given] : []), ...own])].filter(i => !partOf.includes(i));
}

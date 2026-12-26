/**
 * CIV-7185 (Strategy's Scope: spec): what each settled rule covers. A rule in Atlas-Internal's
 * docs/product/decisions/rules-<topic>.md says it straight after its What: line:
 *
 *   - Scope: <screens> · <agencies or routes> · <days and parts of the day> · not: <what it leaves out>
 *
 * Rules older than the line get it when next touched. Pure.
 */
import { createHash } from 'node:crypto';

interface Rule { title: string; line: number; lines: string[] }

const SCOPE = /^\s*- Scope:\s*(.*)$/;

/** The file's rules: a bold list entry or a "##" heading, with a What: line under it. `line` is the title's, from 1. */
export function rulesIn(text: string): Rule[] {
  const all: Rule[] = [];
  text.split('\n').forEach((l, i) => {
    const title = /^- \*\*(.+?)\*\*/.exec(l)?.[1] ?? /^##+ (.+)$/.exec(l)?.[1];
    if (title) all.push({ title: title.trim(), line: i + 1, lines: [l] });
    else all.at(-1)?.lines.push(l);
  });
  return all.filter(r => r.lines.some(l => /^\s*- What:/.test(l)));
}

const scopeOf = (r: Rule): string | null => r.lines.map(l => SCOPE.exec(l)?.[1].trim()).find(Boolean) ?? null;

/** Every line number of every rule, with that rule's scope (null: not stated). */
export function scopeByLine(text: string): Map<number, string | null> {
  return new Map(rulesIn(text).flatMap(r => r.lines.map((_, i) => [r.line + i, scopeOf(r)] as const)));
}

/** What is wrong with a rule's Scope: line, or null when it is right. */
export function scopeProblem(r: Rule): string | null {
  const what = r.lines.findIndex(l => /^\s*- What:/.test(l));
  const next = r.lines.slice(what + 1).find(l => /^\s*- /.test(l)) ?? '';
  const scope = SCOPE.exec(next)?.[1];
  if (scope === undefined) return 'has no Scope: line straight after What:';
  const parts = scope.split('·').map(p => p.trim());
  if (parts.length === 4 && parts.every(Boolean) && /^not: *\S/.test(parts[3])) return null;
  const last = parts.length === 4 && parts.every(Boolean) && !parts[3].startsWith('not:') ? ' (the last one doesn\'t start with "not:")' : '';
  return `needs all four parts: screens · agencies or routes · days and parts of the day · not: what it leaves out${last}`;
}

/** How the list of older rules names one: the titles are private, so this public repo holds only their hashes. */
export const ruleKey = (title: string): string => createHash('sha256').update(title).digest('hex').slice(0, 12);

/**
 * CIV-3199: draws a test round from the question bank (QUESTIONS.md). Rounds draw from the bank; an app is named only
 * once it has 300 different graded questions at 9 in 10 right, each question counted once per Atlas Studio version
 * (Ryan, 2026-12-06: "it can be asked in different rounds but only on different versions of the MCP"). So a draw skips
 * questions already graded for that app on that version, prefers the ones asked least, and spreads across every group.
 */
import type { BankQuestion } from './questionBank';
import { seededRandom, seededShuffle } from '../shared/seededRandom';

export interface DrawOptions {
  n: number;
  /** Bank IDs already graded for this app on this version: a repeat would not count. */
  gradedThisVersion: Set<string>;
  /** Times each bank ID has been asked of this app, any version. */
  timesAsked: Map<string, number>;
  /** Fixed seed, so a draw can be repeated. */
  seed: number;
}

/** Active questions not yet graded on this version, least asked first within each group, taken a group at a time. */
export function drawRound(active: BankQuestion[], o: DrawOptions): string[] {
  // Seeded shuffle, so the same seed gives the same round.
  const open = seededShuffle(active.filter(q => !q.retired && !o.gradedThisVersion.has(q.id)), seededRandom(o.seed));
  const groups = new Map<string, BankQuestion[]>();
  for (const q of open) groups.set(q.group, [...(groups.get(q.group) ?? []), q]);
  for (const qs of groups.values()) qs.sort((a, b) => (o.timesAsked.get(a.id) ?? 0) - (o.timesAsked.get(b.id) ?? 0));
  // Groups with the least-asked question go first, so every group gets a turn before any gets two.
  const order = [...groups.values()].sort((a, b) => (o.timesAsked.get(a[0].id) ?? 0) - (o.timesAsked.get(b[0].id) ?? 0));
  const picked: string[] = [];
  while (picked.length < o.n && order.some(g => g.length)) {
    for (const g of order) {
      const q = g.shift();
      if (q) picked.push(q.id);
      if (picked.length >= o.n) break;
    }
  }
  return picked;
}

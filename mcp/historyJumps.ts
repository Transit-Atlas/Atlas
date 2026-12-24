/**
 * CIV-6628 (Ryan, 2026-12-21, picked 1: "1 and next"): a part of the day in route_history that jumps between its
 * neighbouring schedules (TTC 501, Oct 2017: Midday and Evening every 24 between 5–10 or 9 in Oct 2016 and 9 or 10 in
 * Oct 2018) is marked "no claim" in the answer: the figure stays as History reads it, and the answer says it can't be
 * vouched for. A jump is a grade (a range's slower number, as historyRange says the grade is) more than HISTORY_JUMP_RATIO
 * times both neighbours' grades, or less than 1/HISTORY_JUMP_RATIO of both, where the schedule on each side has a figure
 * for that part of the day. Today's row is a neighbour but never marked.
 */
import { PERIOD_KEYS, PERIOD_LABELS } from '../shared/config';

export const HISTORY_JUMP_RATIO = 2;

type Row = Record<string, unknown> & { schedule?: unknown };
export interface HistoryNoClaim { schedule: string; partOfDay: string; figure: string; before: string; after: string }

const gradeOf = (v: unknown): number | null => {
  const m = typeof v === 'string' ? /^every (\d+)(?:–(\d+))? min/.exec(v) : null;
  return m ? Number(m[2] ?? m[1]) : null;
};
const isToday = (row: Row) => /^Today's schedule/.test(String(row.schedule ?? ''));

export function historyJumps(schedules: readonly Row[]): HistoryNoClaim[] {
  const out: HistoryNoClaim[] = [];
  for (const key of PERIOD_KEYS) {
    const label = PERIOD_LABELS[key];
    const withFigure = schedules.filter(row => gradeOf(row[label]) != null);
    for (let i = 1; i < withFigure.length - 1; i++) {
      const [prev, row, next] = [withFigure[i - 1], withFigure[i], withFigure[i + 1]];
      if (isToday(row)) continue;
      // Neighbours are the adjacent schedules themselves: a part of the day missing from one of them is no neighbour.
      if (schedules.indexOf(prev) !== schedules.indexOf(row) - 1 || schedules.indexOf(next) !== schedules.indexOf(row) + 1) continue;
      const [a, v, b] = [gradeOf(prev[label])!, gradeOf(row[label])!, gradeOf(next[label])!];
      // Strictly more than the ratio: a clean halving or doubling (30 to 60 and back, Kingston 12 in Aug 2023) is an ordinary
      // schedule change, not a jump.
      const slower = v > HISTORY_JUMP_RATIO * a && v > HISTORY_JUMP_RATIO * b;
      const faster = v * HISTORY_JUMP_RATIO < a && v * HISTORY_JUMP_RATIO < b;
      if (slower || faster) out.push({ schedule: String(row.schedule), partOfDay: label, figure: String(row[label]), before: `${prev[label]} (${prev.schedule})`, after: `${next[label]} (${next.schedule})` });
    }
  }
  return out;
}

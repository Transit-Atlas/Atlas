import type { ShapeProperties, TimePeriod } from './cardTypes';
import { headwayToTierColor } from './colors';
import { publicTierIndex } from './publicTierIndex';
import { sharedStretchStopIds } from './sharedStops';

export type StretchProps = ShapeProperties & { sharedStretches?: Array<{ from: number; to: number }> };

export interface StretchPiece { from: number; to: number; headway: number }

/**
 * CIV-1565: stop indices i of a feature where the patterns pooled at stop i differ from those at stop i + 1: a branch
 * split, a merge or a short turn. Off the feature's own shared stretches no pattern pools, so a stretch's first and last
 * stops are always split points. A feature with no shared stretches has none.
 */
export function serviceSplitsAfter(p: StretchProps, sameDirection: readonly StretchProps[]): Set<number> {
  const out = new Set<number>();
  const order = p.stopOrder ?? [];
  if (!p.sharedStretches?.length) return out;
  const own = sharedStretchStopIds(p);
  const key = (stopId: string) => (own.has(stopId)
    ? sameDirection.map((q, k) => (sharedStretchStopIds(q).has(stopId) ? k : -1)).filter(k => k >= 0).join(',')
    : '');
  let prev = order.length > 0 ? key(order[0]) : '';
  for (let i = 0; i + 1 < order.length; i++) {
    const next = key(order[i + 1]);
    if (next !== prev) out.add(i);
    prev = next;
  }
  return out;
}

/**
 * The pieces a drawn stretch (stops `from` to `to`) is coloured in (CIV-1565, replacing #1093 V0). The colour changes
 * only where the route's branches split or a short turn ends (`splitsAfter`): the stretch is cut at each split inside it,
 * and an end stop that is itself a split stop is a section of its own. Each section takes its worst stop's value, and the
 * piece joining two sections takes the worse of the two. So a slower stop away from any split still colours its whole
 * section (no one-segment stub), and no piece is ever better than the worse of its own two stops. Neighbouring pieces in
 * the same colour are joined. Map periods only: the all-day value keeps one colour per stretch. No published value changes.
 */
export function branchSplitPieces(
  period: TimePeriod,
  from: number,
  to: number,
  valueAt: (i: number) => number | null | undefined,
  splitsAfter: ReadonlySet<number>,
): StretchPiece[] {
  const worst = (a: number, b: number): number | null => {
    let w: number | null = null;
    for (let i = a; i <= b; i++) { const v = valueAt(i); if (v != null && (w == null || v > w)) w = v; }
    return w;
  };
  const whole = worst(from, to);
  if (whole == null) return [];
  if (period === 'all' || to - from < 2) return [{ from, to, headway: whole }];
  const cuts = new Set<number>();
  for (let i = from; i < to; i++) if (splitsAfter.has(i)) cuts.add(i);
  if (splitsAfter.has(from - 1)) cuts.add(from);
  if (splitsAfter.has(to)) cuts.add(to - 1);
  // CIV-1565 attempt 2 (keeps #1093 V0): within the end section, a range end stop a public tier worse than every other
  // stop of that section colours only its own end piece, so one slow end stop (a thinner pattern there, SEPTA 26 at
  // Battersby St) never paints the whole section. Sections of 3 or more stops only.
  const tier = (i: number) => { const v = valueAt(i); return v == null ? null : publicTierIndex(v); };
  const endPeels = (end: number, lo: number, hi: number): boolean => {
    if (hi - lo < 2) return false;
    const t = tier(end);
    if (t == null) return false;
    for (let i = lo; i <= hi; i++) { if (i === end) continue; const o = tier(i); if (o != null && o >= t) return false; }
    return true;
  };
  const sorted = [...cuts].sort((a, b) => a - b);
  const firstEnd = sorted.find(c => c >= from) ?? to;
  const lastStart = (sorted.filter(c => c < to).pop() ?? from - 1) + 1;
  if (endPeels(from, from, firstEnd)) cuts.add(from);
  if (endPeels(to, lastStart, to)) cuts.add(to - 1);
  const sections: Array<{ from: number; to: number; w: number }> = [];
  let s0 = from;
  for (let i = from; i <= to; i++) {
    if (i === to || cuts.has(i)) {
      const w = worst(s0, i);
      sections.push({ from: s0, to: i, w: w ?? whole });
      s0 = i + 1;
    }
  }
  const pieces: StretchPiece[] = [];
  const add = (a: number, b: number, headway: number) => {
    const last = pieces.at(-1);
    if (last && last.to === a && headwayToTierColor(last.headway) === headwayToTierColor(headway)) {
      last.to = b; last.headway = Math.max(last.headway, headway);
    } else pieces.push({ from: a, to: b, headway });
  };
  sections.forEach((sec, k) => {
    if (sec.to > sec.from) add(sec.from, sec.to, sec.w);
    const next = sections[k + 1];
    if (next) add(sec.to, next.from, Math.max(sec.w, next.w));
  });
  return pieces;
}

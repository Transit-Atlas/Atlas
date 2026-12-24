/** Headway adherence (average wait, per-window gaps, band stats). Split from segmentDelay.ts (CIV-4113). */
import { median, percentile } from './segmentStats.js';

/** Average wait for a rider arriving at random: Σgap² / (2·Σgap). */
export function averageWaitSec(gaps: number[]): number | null {
  const sum = gaps.reduce((a, b) => a + b, 0);
  if (sum <= 0) return null;
  return gaps.reduce((a, g) => a + g * g, 0) / (2 * sum);
}

export interface HeadwayBandStat {
  gaps: number;
  days: number;
  scheduledMedianGapSec: number;
  actualMedianGapSec: number;
  /** Share of gaps within ±50% of that window's scheduled gap. */
  withinShare: number;
  /** Actual average wait minus scheduled average wait (excess wait time, "Extra wait" on the card); null if unmeasurable. */
  excessWaitSec: number | null;
  /** Nearest-rank 10th and 90th percentiles of the actual gaps: 8 in 10 gaps fall between them. */
  gapP10Sec: number;
  gapP90Sec: number;
  /** Nearest-rank 10th and 90th percentiles of the timetable's gaps, so a period that mixes headways reads as a range. */
  scheduledP10Sec: number;
  scheduledP90Sec: number;
}


/** Scheduled trips further apart than this are a service break, not a headway. */
const SERVICE_BREAK_SEC = 1800;

/**
 * Headway adherence at one stop for one (service date, band) window.
 *
 * A pass we failed to observe would look like a long gap, so gaps are only
 * measured across stretches where every scheduled trip in a row was seen at
 * this stop (matched by trip ID): within such a stretch, actual gaps are
 * between successive vehicles of any trip, scheduled gaps between those
 * timetable trips. A service break (over 30 min between scheduled trips) isn't a
 * headway, so it ends a stretch there (CIV-6202: it used to drop the whole stretch,
 * good service on both sides included). Stretches shorter than `minRun` trips are dropped.
 */
export function headwayWindows(
  scheduled: { tripId: string; t: number }[],
  observedByTrip: Map<string, number>,
  observedAll: number[],
  minRun = 4,
): { actualGaps: number[]; scheduledGaps: number[]; actualAt: number[] }[] {
  const sched = [...scheduled].sort((a, b) => a.t - b.t);
  const all = [...observedAll].sort((a, b) => a - b);
  const out: { actualGaps: number[]; scheduledGaps: number[]; actualAt: number[] }[] = [];
  let run: { tripId: string; t: number; seen: number }[] = [];
  const flush = () => {
    if (run.length >= minRun) {
      const lo = Math.min(...run.map(r => r.seen));
      const hi = Math.max(...run.map(r => r.seen));
      const inside = all.filter(t => t >= lo && t <= hi);
      const gaps = (xs: number[]) => xs.slice(1).map((x, i) => x - xs[i]);
      // actualAt: when the later vehicle of each gap passed (epoch seconds), for the gaps-through-the-day chart.
      out.push({ actualGaps: gaps(inside), scheduledGaps: gaps(run.map(r => r.t)), actualAt: inside.slice(1) });
    }
    run = [];
  };
  for (const s of sched) {
    const seen = observedByTrip.get(s.tripId);
    if (seen == null) { flush(); continue; }
    if (run.length && s.t - run[run.length - 1].t > SERVICE_BREAK_SEC) flush();
    run.push({ ...s, seen });
  }
  flush();
  return out;
}

export function headwayBandStat(
  windows: { date: string; actualGaps: number[]; scheduledGaps: number[] }[],
): HeadwayBandStat | null {
  const usable = windows.filter(w => w.actualGaps.length && w.scheduledGaps.length);
  if (usable.length === 0) return null;
  let ewtSum = 0, weight = 0, within = 0, gaps = 0;
  for (const w of usable) {
    // Grade each window against its own schedule, so mixing a 4-min morning
    // with a 10-min evening doesn't make either look irregular.
    const schedMedian = median(w.scheduledGaps)!;
    within += w.actualGaps.filter(g => Math.abs(g - schedMedian) <= 0.5 * schedMedian).length;
    gaps += w.actualGaps.length;
    const a = averageWaitSec(w.actualGaps);
    const sw = averageWaitSec(w.scheduledGaps);
    if (a == null || sw == null) continue;
    const span = w.scheduledGaps.reduce((x, y) => x + y, 0);
    ewtSum += (a - sw) * span;
    weight += span;
  }
  return {
    gaps,
    days: new Set(usable.map(w => w.date)).size,
    scheduledMedianGapSec: Math.round(median(usable.flatMap(w => w.scheduledGaps))!),
    actualMedianGapSec: Math.round(median(usable.flatMap(w => w.actualGaps))!),
    gapP10Sec: Math.round(percentile(usable.flatMap(w => w.actualGaps), 0.1)!),
    gapP90Sec: Math.round(percentile(usable.flatMap(w => w.actualGaps), 0.9)!),
    scheduledP10Sec: Math.round(percentile(usable.flatMap(w => w.scheduledGaps), 0.1)!),
    scheduledP90Sec: Math.round(percentile(usable.flatMap(w => w.scheduledGaps), 0.9)!),
    withinShare: Math.round((within / gaps) * 100) / 100,
    excessWaitSec: weight ? Math.round(ewtSum / weight) : null,
  };
}

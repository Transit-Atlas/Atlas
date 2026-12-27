/** Holds and standing-still spells near stops. Split from segmentDelay.ts (CIV-4113). */
import { SEGMENT_DEFAULTS, type Pattern, type PatternStop, type Projected } from './segmentProjection.js';

export interface HoldEvent {
  stopId: string;
  start: number;
  end: number;
}

/** One spell a vehicle stood still: where along the shape, when, and the nearest stop within `nearM` (null: between stops). */
export interface StandStill {
  stopId: string | null;
  along: number;
  start: number;
  end: number;
}

export interface StandStillOpts {
  /** Shortest spell counted (seconds from the first sample in place to the last). */
  minSec: number;
  /** Most the vehicle may move along the shape from the spell's first sample and still be standing still (metres). */
  stillM: number;
  /** A spell centred within this many metres of a stop is at that stop. */
  nearM: number;
  maxPerpM: number;
  maxGapSec: number;
}

export const HOLD_DEFAULTS: StandStillOpts = { minSec: 120, stillM: 25, nearM: 60, maxPerpM: SEGMENT_DEFAULTS.maxPerpM, maxGapSec: SEGMENT_DEFAULTS.maxBracketGapSec };

/**
 * Every spell a vehicle sat still (moved under `stillM` along the shape) for at least `minSec`, at a stop or between stops.
 * With ~1-minute positions, 2+ minutes means 3+ samples in place. This can't tell a deliberate hold from a breakdown, a
 * red light or blocked road ahead.
 */
export function detectStandStills(projected: Projected[], pattern: Pattern, opts: StandStillOpts = HOLD_DEFAULTS): StandStill[] {
  const pts = projected.filter(p => p.perpM <= opts.maxPerpM);
  const out: StandStill[] = [];
  let i = 0;
  while (i < pts.length) {
    let j = i;
    while (
      j + 1 < pts.length
      && Math.abs(pts[j + 1].along - pts[i].along) <= opts.stillM
      && pts[j + 1].t - pts[j].t <= opts.maxGapSec
    ) j++;
    if (pts[j].t - pts[i].t >= opts.minSec) {
      const at = (pts[i].along + pts[j].along) / 2;
      let best: PatternStop | null = null;
      for (const s of pattern.stops) {
        if (Math.abs(s.along - at) <= opts.nearM && (!best || Math.abs(s.along - at) < Math.abs(best.along - at))) best = s;
      }
      out.push({ stopId: best?.stopId ?? null, along: at, start: pts[i].t, end: pts[j].t });
      i = j + 1;
    } else {
      i++;
    }
  }
  return out;
}

/**
 * Times a vehicle sat still for at least `minSec` within `nearM` of a stop. Reported per stop, not folded into running time.
 */
export function detectHolds(projected: Projected[], pattern: Pattern, opts: StandStillOpts = HOLD_DEFAULTS): HoldEvent[] {
  return detectStandStills(projected, pattern, opts)
    .filter((s): s is StandStill & { stopId: string } => s.stopId != null)
    .map(({ stopId, start, end }) => ({ stopId, start, end }));
}

/**
 * Whether a stationary spell counts as "stood still near this stop": not
 * within 10 min of a trip-number change or the car leaving the feed, not at
 * either end of the pattern, not near a carhouse, inside the trip's scheduled
 * span, and longer than the timetable's own dwell there by 2+ min. Returns the
 * excess seconds, or null.
 */
export function standingStillExcess(input: {
  start: number;
  end: number;
  runFirst: number;
  runLast: number;
  stopIndex: number;
  patternStops: number;
  nearCarhouse: boolean;
  scheduledStart: number;
  scheduledEnd: number;
  scheduledDwellSec: number;
}): number | null {
  if (input.start - input.runFirst < 600 || input.runLast - input.end < 600) return null;
  if (input.stopIndex < 2 || input.stopIndex > input.patternStops - 3) return null;
  if (input.nearCarhouse) return null;
  if (input.start < input.scheduledStart || input.end > input.scheduledEnd) return null;
  const excess = (input.end - input.start) - input.scheduledDwellSec;
  return excess >= 120 ? excess : null;
}

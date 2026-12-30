/** Projecting position samples onto a pattern's shape and timing each stop passage. Split from segmentDelay.ts (CIV-4113). */
import { projectOntoShape, type Shape, type ShapeProjection } from './shapeProjection.js';

export interface PatternStop {
  stopId: string;
  along: number; // metres along the pattern's shape
}

export interface Pattern {
  id: string;
  directionId: number;
  shape: Shape;
  stops: PatternStop[];
}

export interface PositionSample {
  t: number; // epoch seconds
  lat: number;
  lon: number;
}

export interface StopPassage {
  stopId: string;
  t: number;
}

export const SEGMENT_DEFAULTS = {
  /** A sample further than this from the shape ends the leg (diversion or bad fix). */
  maxPerpM: 50,
  /** Faster than this between samples is a bad fix, not a streetcar (90 km/h). */
  maxSpeedMps: 25,
  /** Max time between the two samples bracketing a stop. */
  maxBracketGapSec: 150,
};

export interface Projected {
  t: number;
  along: number;
  perpM: number;
}

/**
 * Whether a run on a loop (a line ending where it starts) is first seen parked where the line ends: the bus waiting to set off stands on
 * the line's last metres as well as its first, and read there every later position runs backwards, so the whole run was lost.
 * Only a run that then goes out along the line's first half counts; one first seen on its way in stays at the end.
 */
function loopStart(samples: PositionSample[], pattern: Pattern): boolean {
  // CIV-7398, study branch only, never merged: off, so a compare shows what CIV-7225's loop rule changes.
  if (process.env.LIVE_STUDY_LOOP_START === 'off') return false;
  const { shape } = pattern, first = samples[0] && projectOntoShape(shape, samples[0].lat, samples[0].lon);
  if (!first || first.along < shape.total - 300) return false;
  const start = projectOntoShape(window(shape, 0, 300), samples[0].lat, samples[0].lon);
  if (!start || start.perpDistM > 150) return false;
  return samples.some(s => { const p = projectOntoShape(shape, s.lat, s.lon); return !!p && p.perpDistM <= 50 && p.along > 300 && p.along < shape.total / 2; });
}

/** Sub-shape covering [from, to] metres along, with its cumulative offset. */
function window(shape: Shape, from: number, to: number): Shape {
  let i = 0;
  while (i < shape.cum.length - 1 && shape.cum[i + 1] < from) i++;
  let j = i + 1;
  while (j < shape.cum.length - 1 && shape.cum[j] < to) j++;
  return { pts: shape.pts.slice(i, j + 1), cum: shape.cum.slice(i, j + 1), total: shape.total };
}

export function projectRun(samples: PositionSample[], pattern: Pattern): Projected[] {
  const out: Projected[] = [];
  const loop = loopStart(samples, pattern);
  let hint: number | null = loop ? 0 : null;
  for (const s of samples) {
    // Search near the previous position first (samples are ~1 min apart); fall back to the whole shape.
    let p: ShapeProjection | null = null;
    if (hint != null) {
      p = projectOntoShape(window(pattern.shape, hint - 300, hint + 2000), s.lat, s.lon);
      if (p && p.perpDistM > (loop && hint === 0 ? 150 : 50)) p = null;
    }
    p ??= projectOntoShape(pattern.shape, s.lat, s.lon);
    if (!p) continue;
    out.push({ t: s.t, along: p.along, perpM: p.perpDistM });
    if (p.perpDistM <= 50) hint = p.along;
  }
  return out;
}

/**
 * Times a run passed each stop of its pattern, interpolated between the two
 * samples either side of the stop. A stop is skipped when those samples are
 * too far apart in time or the vehicle went backwards. Passages are split
 * into legs at any off-shape sample, so a stop pair that spans a diversion
 * never becomes a segment observation. Samples implying an impossible speed
 * are dropped as bad GPS fixes. `offsetM` shifts the measured point along the shape: 25 gives the moment the vehicle
 * left the stop (its departure), which is what a timetable's time means; 0 is when it reached it.
 */
export function stopPassages(projected: Projected[], pattern: Pattern, opts = SEGMENT_DEFAULTS, offsetM = 0): StopPassage[][] {
  const legs: Projected[][] = [[]];
  for (const p of projected) {
    const leg = legs[legs.length - 1];
    if (p.perpM > opts.maxPerpM) {
      if (leg.length) legs.push([]);
      continue;
    }
    const prev = leg[leg.length - 1];
    if (prev && p.t > prev.t && Math.abs(p.along - prev.along) / (p.t - prev.t) > opts.maxSpeedMps) continue;
    leg.push(p);
  }
  return legs.filter(l => l.length >= 2).map(leg => {
    const out: StopPassage[] = [];
    let i = 0;
    for (const stop of pattern.stops) {
      const target = stop.along + offsetM;
      while (i < leg.length - 1 && leg[i + 1].along < target) i++;
      if (i >= leg.length - 1) break;
      const a = leg[i];
      const b = leg[i + 1];
      if (!(a.along <= target && b.along >= target) || b.along <= a.along) continue;
      if (b.t <= a.t || b.t - a.t > opts.maxBracketGapSec) continue;
      const frac = (target - a.along) / (b.along - a.along);
      out.push({ stopId: stop.stopId, t: a.t + frac * (b.t - a.t) });
    }
    return out;
  });
}

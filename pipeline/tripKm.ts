/**
 * CIV-4446: a trip's km, measured on its shape's geometry between its first and last stop (Strategy's review, 2026-12-07):
 * each stop is placed on the shape in order, never stepping back, so a loop that ends where it starts reads its whole
 * length. shape_dist_traveled is not read (its units differ by feed). Null where the trip has no usable shape or stops.
 */
import { buildShape, projectOntoShape, type Shape, type ShapeProjection } from '../shared/shapeProjection.js';

export function kmAlongShape(shape: Shape, stops: ReadonlyArray<{ lat: number; lon: number }>): number | null {
  if (shape.pts.length < 2 || stops.length < 2) return null;
  let first: number | null = null, along = 0;
  for (const s of stops) {
    const p: ShapeProjection | null = first == null ? firstStopOnShape(shape, s.lat, s.lon) : projectOntoShape(shape, s.lat, s.lon, along);
    if (!p) return null;
    if (first == null) first = p.along;
    along = p.along;
  }
  return Math.round((along - first!) / 100) / 10;
}

/** How much nearer the shape's far end must be before a trip's first stop is placed there instead of near its start. */
const FIRST_STOP_TIE_M = 30;

/**
 * The first stop's place on the shape. On a loop that ends where it starts (Grand Junction R1, R2, R11: hand-sum check,
 * CIV-4446), the stop is as near the shape's last segment as its first, and the last one won by a few metres, so every
 * later stop sat at the end and the trip read 0 to 1.5 km. The first half of the shape wins unless the far end is clearly
 * nearer.
 */
function firstStopOnShape(shape: Shape, lat: number, lon: number): ShapeProjection | null {
  const best = projectOntoShape(shape, lat, lon);
  if (!best) return null;
  const cut = shape.cum.findIndex(c => c > shape.total / 2);
  if (cut < 2) return best;
  const firstHalf: Shape = { pts: shape.pts.slice(0, cut + 1), cum: shape.cum.slice(0, cut + 1), total: shape.cum[cut] };
  const early = projectOntoShape(firstHalf, lat, lon);
  return early && early.perpDistM <= best.perpDistM + FIRST_STOP_TIE_M ? early : best;
}

/** A shape from processing's points ([lat, lon], parseGtfs), in the [lon, lat] order buildShape takes. */
export const shapeFromLatLon = (points: ReadonlyArray<[number, number]>): Shape => buildShape(points.map(([lat, lon]) => [lon, lat]));

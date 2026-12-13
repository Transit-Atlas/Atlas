/**
 * CIV-5331: the one motion helper for Live vehicles, used by the Live map (main Live and Studio, which draw through the same
 * layer) and by Follow (CIV-5301). Between two reported positions a vehicle glides along its route line (the directional
 * shape it was matched to, liveDirection's shapePath), or straight where the line can't be followed, and stops at the
 * newest report: no guessing ahead of what the feed said. Its numbers are in shared/rules/live.ts.
 */
import { metresBetween, projectOntoSegment } from './geoDistance.js';
import { LIVE_GLIDE_DETOUR_MAX, LIVE_GLIDE_MAX_JUMP_M, LIVE_GLIDE_MS, LIVE_GLIDE_ON_LINE_M } from './rules/live.js';

export type LonLat = readonly [number, number];

const metres = (a: LonLat, b: LonLat) => metresBetween({ lon: a[0], lat: a[1] }, { lon: b[0], lat: b[1] });

/** Where a point sits on a line: the segment, how far along it (0-1), and how far off the line. */
function placeOnLine(p: LonLat, line: readonly LonLat[]): { i: number; t: number; offM: number } | null {
  let best: { i: number; t: number; offM: number } | null = null;
  for (let i = 0; i < line.length - 1; i++) {
    const { t, offM } = projectOntoSegment({ lon: p[0], lat: p[1] }, line[i], line[i + 1]);
    if (!best || offM < best.offM) best = { i, t, offM };
  }
  return best;
}

/**
 * The way from one reported position to the next: along the route line when both sit on it and the next lies ahead,
 * else straight. It always starts at `from` and ends exactly at `to`.
 */
export function glidePath(from: LonLat, to: LonLat, line?: readonly LonLat[] | null): LonLat[] {
  const straight: LonLat[] = [from, to];
  if (!line || line.length < 2) return straight;
  const a = placeOnLine(from, line);
  const b = placeOnLine(to, line);
  if (!a || !b || a.offM > LIVE_GLIDE_ON_LINE_M || b.offM > LIVE_GLIDE_ON_LINE_M) return straight;
  if (b.i < a.i || (b.i === a.i && b.t <= a.t)) return straight;
  const path: LonLat[] = [from, ...line.slice(a.i + 1, b.i + 1), to];
  const direct = metres(from, to);
  return pathLength(path) > Math.max(direct * LIVE_GLIDE_DETOUR_MAX, LIVE_GLIDE_ON_LINE_M * 2) ? straight : path;
}

function pathLength(path: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += metres(path[i - 1], path[i]);
  return total;
}

/** The point a share (0-1) of the way along a path, by distance; clamped, so it never passes either end. */
export function glidePointAlong(path: readonly LonLat[], share: number): LonLat {
  if (path.length === 1 || share <= 0) return path[0];
  if (share >= 1) return path[path.length - 1];
  const legs = path.slice(1).map((p, i) => metres(path[i], p));
  let left = legs.reduce((s, m) => s + m, 0) * share;
  for (let i = 0; i < legs.length; i++) {
    if (left <= legs[i] && legs[i] > 0) {
      const f = left / legs[i];
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f];
    }
    left -= legs[i];
  }
  return path[path.length - 1];
}

interface Glide { path: LonLat[]; startMs: number; target: LonLat }

/**
 * Each vehicle's glide, by key. `report` takes a vehicle's newest position as each poll arrives; `at` gives where to draw
 * it at a moment. A first sighting or a long jump is drawn at the report at once.
 */
export class LiveMotion {
  private glides = new Map<string, Glide>();

  constructor(private readonly durationMs: number = LIVE_GLIDE_MS) {}

  report(key: string, to: LonLat, nowMs: number, line?: readonly LonLat[] | null): void {
    const g = this.glides.get(key);
    if (g && g.target[0] === to[0] && g.target[1] === to[1]) return;
    const from = g ? this.at(key, nowMs) : null;
    const path = from && metres(from, to) <= LIVE_GLIDE_MAX_JUMP_M ? glidePath(from, to, line) : [to];
    this.glides.set(key, { path, startMs: nowMs, target: to });
  }

  /** Where to draw the vehicle now; null for a key never reported. */
  at(key: string, nowMs: number): LonLat | null {
    const g = this.glides.get(key);
    if (!g) return null;
    if (this.durationMs <= 0) return g.target;
    return glidePointAlong(g.path, (nowMs - g.startMs) / this.durationMs);
  }

  /** The newest report for a key and how long until the vehicle is drawn there (0 once it has arrived); null if never reported. */
  target(key: string, nowMs: number): { at: LonLat; leftMs: number } | null {
    const g = this.glides.get(key);
    if (!g) return null;
    return { at: g.target, leftMs: g.path.length > 1 ? Math.max(0, this.durationMs - (nowMs - g.startMs)) : 0 };
  }

  /** Whether any vehicle is still on its way to its newest report. */
  moving(nowMs: number): boolean {
    for (const g of this.glides.values()) if (g.path.length > 1 && this.durationMs > 0 && nowMs - g.startMs < this.durationMs) return true;
    return false;
  }

  /** Forget vehicles no longer reported. */
  keep(keys: ReadonlySet<string>): void {
    for (const key of this.glides.keys()) if (!keys.has(key)) this.glides.delete(key);
  }
}

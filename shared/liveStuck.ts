/**
 * CIV-4070 M4 / CIV-4075: stuck time, the time a vehicle stood still between stops on a Speed stretch. Every threshold is
 * STUCK_TIME's (shared/rules/live.ts). A run's spells are found as its traversals are built (shared/liveSpeed.ts
 * speedTraversals), each kept with the pattern stops either side of it; traversals at the run's own line ends are marked
 * there (patternLineEnd), and once every run is read dropLineEnds leaves those out and sets each other traversal's stuckSec.
 */
import { STUCK_TIME } from './rules/live.js';
import { latDegreesFor } from './geoDistance.js';
import { projectOntoShape, type Shape } from './shapeProjection.js';
import { detectStandStills, SEGMENT_DEFAULTS, type Pattern, type Projected, type StandStill } from './segmentDelay.js';
import type { SpeedTraversal } from './liveSpeed.js';

/** The stuck-time thresholds: STUCK_TIME's, or another set in a test. */
export type StuckOpts = Pick<typeof STUCK_TIME, 'minSec' | 'stillM' | 'nearStopM' | 'weekends'>;

/** A stand-still away from any stop, with the pattern stops before and after it along the route. */
export interface StuckSpell extends StandStill {
  beforeStopId: string;
  afterStopId: string;
  /** Where it stood, on the route's line. */
  lat: number;
  lon: number;
  /** CIV-4173: the traffic signal it waited at when it meets the red-light test (STUCK_TIME.redLight); still counted. */
  signal?: string;
}

/** A traffic signal (CIV-4173), from the agency's signal file (scripts/live/live-agency-config.ts loadTrafficSignals). */
export interface TrafficSignal {
  name: string;
  lat: number;
  lon: number;
}

/** The red-light test's distances: STUCK_TIME.redLight's, or another set in a test. */
export type RedLightOpts = Pick<typeof STUCK_TIME.redLight, 'beforeSignalM' | 'stopPastSignalM' | 'signalOnRouteM'>;

/** A signal projected onto a pattern's line: its distance along it. */
export interface SignalOnRoute {
  name: string;
  along: number;
}

/** The point `along` metres along a shape. */
export function pointAlong(shape: Shape, along: number): { lat: number; lon: number } {
  const { pts, cum } = shape;
  let i = 0;
  while (i < cum.length - 2 && cum[i + 1] < along) i++;
  const seg = cum[i + 1] - cum[i], f = seg > 0 ? Math.min(1, Math.max(0, (along - cum[i]) / seg)) : 0;
  const [lon0, lat0] = pts[i], [lon1, lat1] = pts[Math.min(i + 1, pts.length - 1)];
  return { lat: lat0 + (lat1 - lat0) * f, lon: lon0 + (lon1 - lon0) * f };
}

const onRouteMemo = new WeakMap<Shape, WeakMap<readonly TrafficSignal[], SignalOnRoute[]>>();

/** The signals within opts.signalOnRouteM of a shape's line, each with its distance along it (memoised per shape and list). */
export function signalsOnRoute(shape: Shape, signals: readonly TrafficSignal[], opts: RedLightOpts = STUCK_TIME.redLight): SignalOnRoute[] {
  const byList = onRouteMemo.get(shape) ?? onRouteMemo.set(shape, new WeakMap()).get(shape)!;
  const hit = byList.get(signals);
  if (hit) return hit;
  // A box around the line first, so only nearby signals are projected.
  const lats = shape.pts.map(p => p[1]), lons = shape.pts.map(p => p[0]);
  const padLat = latDegreesFor(opts.signalOnRouteM * 2);
  const padLon = padLat / Math.max(0.1, Math.cos((Math.max(...lats.map(Math.abs)) * Math.PI) / 180));
  const [s, n, w, e] = [Math.min(...lats) - padLat, Math.max(...lats) + padLat, Math.min(...lons) - padLon, Math.max(...lons) + padLon];
  const out: SignalOnRoute[] = [];
  for (const sig of signals) {
    if (sig.lat < s || sig.lat > n || sig.lon < w || sig.lon > e) continue;
    const p = projectOntoShape(shape, sig.lat, sig.lon);
    if (p && p.perpDistM <= opts.signalOnRouteM) out.push({ name: sig.name, along: p.along });
  }
  out.sort((a, b) => a.along - b.along);
  byList.set(signals, out);
  return out;
}

/**
 * The red-light test (CIV-4173): the nearest signal 0 to opts.beforeSignalM ahead of a spot, when the next stop after the
 * spot is 0 to opts.stopPastSignalM past that signal; null when none passes. A red light with the stop just past it: the
 * vehicle waits for the light, then stops again at the stop.
 */
export function redLightSignal(
  spotAlong: number, nextStopAlong: number, onRoute: readonly SignalOnRoute[], opts: RedLightOpts = STUCK_TIME.redLight,
): SignalOnRoute | null {
  for (const sig of onRoute) {
    const ahead = sig.along - spotAlong, stopPast = nextStopAlong - sig.along;
    if (ahead >= 0 && ahead <= opts.beforeSignalM && stopPast >= 0 && stopPast <= opts.stopPastSignalM) return sig;
  }
  return null;
}

/**
 * A run's stand-stills away from any stop, each with its bracketing stops. A spell before the pattern's first stop or past
 * its last is an end-of-line wait and is left out here; spells on a stretch touching either are left out by dropLineEnds.
 * With the agency's traffic signals, a spell that meets the red-light test carries the signal's name (CIV-4173).
 */
export function stuckSpells(
  projected: Projected[], pattern: Pattern, opts: StuckOpts, signals: readonly TrafficSignal[] | null = null,
): StuckSpell[] {
  const found = detectStandStills(projected, pattern, {
    minSec: opts.minSec, stillM: opts.stillM, nearM: opts.nearStopM,
    maxPerpM: SEGMENT_DEFAULTS.maxPerpM, maxGapSec: SEGMENT_DEFAULTS.maxBracketGapSec,
  });
  return found.flatMap(s => {
    if (s.stopId != null) return [];
    const before = [...pattern.stops].reverse().find(x => x.along <= s.along), after = pattern.stops.find(x => x.along > s.along);
    if (!before || !after) return [];
    const light = signals?.length ? redLightSignal(s.along, after.along, signalsOnRoute(pattern.shape, signals)) : null;
    return [{ ...s, beforeStopId: before.stopId, afterStopId: after.stopId, ...pointAlong(pattern.shape, s.along), ...(light ? { signal: light.name } : {}) }];
  });
}

/** Seconds of [a, b] covered by the spells. */
export function stuckSecIn(spells: readonly StandStill[], a: number, b: number): number {
  let sec = 0;
  for (const s of spells) sec += Math.max(0, Math.min(b, s.end) - Math.max(a, s.start));
  return Math.round(sec);
}

/**
 * The line-end rule (CIV-4074/4075), the one Speed and Stuck share: a run's line ends are its own pattern's first and last
 * stops, and a stretch touching either is left out for that run. Narrowed from a test that also took in every station or
 * loop stop, stops near a carhouse and stops near any terminal or turn-back, which hid 35 of TTC 501's 115 stretches,
 * downtown ones like Osgoode Station and Adelaide/Yonge among them. A pull-in or pull-out trip's pattern ends at the
 * carhouse, so its own ends cover that.
 */
export function patternLineEnd(pattern: Pick<Pattern, 'stops'>): (stopId: string) => boolean {
  const first = pattern.stops[0]?.stopId, last = pattern.stops[pattern.stops.length - 1]?.stopId;
  return (stopId: string) => stopId === first || stopId === last;
}

/**
 * After every run is read: leaves out the line-end traversals (`lineEnd`, patternLineEnd) and sets each other traversal's
 * stuckSec and redLightSec from its spells. A kept traversal doesn't touch its pattern's first or last stop, so none of its
 * spells sits next to a line end. Traversals built without stuck time pass through unchanged unless at a line end.
 */
export function dropLineEnds(traversals: readonly SpeedTraversal[]): SpeedTraversal[] {
  return traversals.flatMap(({ stuckSpells: spells, ...t }) => {
    if (t.lineEnd) return [];
    if (!spells) return [t];
    return [{ ...t, stuckSec: stuckSecIn(spells, -Infinity, Infinity), redLightSec: stuckSecIn(spells.filter(s => s.signal), -Infinity, Infinity) }];
  });
}

/** The spells dropLineEnds counts, each with its traversal (CIV-4173's trial spots file); red-light ones included. */
export function countedSpells(traversals: readonly SpeedTraversal[]): { traversal: SpeedTraversal; spell: StuckSpell }[] {
  return traversals.flatMap(t => (t.lineEnd ? [] : (t.stuckSpells ?? []).map(spell => ({ traversal: t, spell }))));
}

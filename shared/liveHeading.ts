import { metresBetween, type LatLon } from './geoDistance.js';
import { MOVED_HEADING_MIN_M } from './rules/live.js';

/**
 * CIV-5304 (Ryan, on YRT vehicles drawn as circles on Yonge: "why are vehicles here circle but other routes use a arrow
 * idgi"): the one heading a Live vehicle marker points along, clockwise from north, or null for a plain dot. The feed's
 * own bearing first; without one, the heading of the directional shape the vehicle sits on (inferLiveDirection); without
 * that, the way it moved since its last position. A dot only when none of these is known.
 */
export interface HeadingInput {
  bearing?: number | null;
  shapeBearing?: number | null;
  movedBearing?: number | null;
}

const valid = (b: number | null | undefined): b is number => typeof b === 'number' && Number.isFinite(b) && b >= 0 && b <= 360;

export function vehicleHeading(v: HeadingInput): number | null {
  if (valid(v.bearing)) return v.bearing;
  if (valid(v.shapeBearing)) return v.shapeBearing;
  if (valid(v.movedBearing)) return v.movedBearing;
  return null;
}

/** The heading from one position to the next, or null when they are under MOVED_HEADING_MIN_M apart (GPS jitter stays a dot). */
export function movedBearing(from: LatLon, to: LatLon): number | null {
  if (metresBetween(from, to) < MOVED_HEADING_MIN_M) return null;
  const rad = Math.PI / 180;
  const north = to.lat - from.lat;
  const east = (to.lon - from.lon) * Math.cos(((from.lat + to.lat) / 2) * rad);
  return (Math.atan2(east, north) / rad + 360) % 360;
}

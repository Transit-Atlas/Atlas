/**
 * CIV-5206: the one place an agency's files are turned into stored JSON. Minute values (waits, gaps, clock times, running
 * times) keep at most 2 decimals: routes read to the second (TTC 1 and 4, #1824) and figures split into thirds stored
 * floating-point noise such as a max gap of 13.000000000000057 or an edge of 503.3333333333333. 2 decimals keep every
 * second-level value (5½ min stays 5.5) and change no figure shown.
 *
 * Everything else that is not a whole number is a place, not a minute, and keeps its precision: map coordinates, stop
 * positions along a line (0–1) and stop latitudes and longitudes (survey of 652 agencies' stored files, 2026-12-12).
 */
export const STORED_DECIMALS = 2;
export const FULL_PRECISION_KEYS: ReadonlySet<string> = new Set(['coordinates', 'fullLine', 'stopPositions', 'fullStopPositions', 'lat', 'lon', 'center']);

const SCALE = 10 ** STORED_DECIMALS;

/** A number as stored: whole numbers as they are, others at STORED_DECIMALS. */
export function storedMinutes(value: number): number {
  if (Number.isInteger(value) || !Number.isFinite(value)) return value;
  const rounded = Math.round(value * SCALE) / SCALE;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** JSON.stringify for an agency's stored files: minute values at STORED_DECIMALS, places (FULL_PRECISION_KEYS) untouched. */
export function storedJson(value: unknown): string {
  const keep = new WeakSet<object>();
  return JSON.stringify(value, function (this: unknown, key: string, v: unknown) {
    const inKept = typeof this === 'object' && this !== null && keep.has(this);
    if (v !== null && typeof v === 'object' && (inKept || FULL_PRECISION_KEYS.has(key))) {
      keep.add(v);
      return v;
    }
    if (typeof v === 'number' && !inKept && !FULL_PRECISION_KEYS.has(key)) return storedMinutes(v);
    return v;
  });
}

/**
 * A stop's position, or null where either half isn't a number (CIV-7785). Atlas's files hold null for a stop whose feed gives
 * no location, and Number(null) or Number('') is 0: read that way the stop sits at 0,0, off Africa.
 */
export function stopPlace(stop: { lat?: unknown; lon?: unknown } | null | undefined): { lat: number; lon: number } | null {
  const lat = parseFloat(String(stop?.lat)), lon = parseFloat(String(stop?.lon));
  return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
}

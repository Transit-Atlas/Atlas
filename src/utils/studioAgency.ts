import { metresBetween } from '../../shared/geoDistance';
import { getSavedView } from './regionView';
import { MAP_URL, readLink } from '../../shared/urlSchema';
const KEY = 'atlas_studio_agency';

/** CIV-1883: the agency Studio was last on, kept in this browser so Studio reopens on it (storage can be blocked: null then). */
export function getSavedStudioAgency(): string | null {
  try { return localStorage.getItem(KEY) || null; } catch { return null; }
}

export function saveStudioAgency(slug: string): void {
  try { localStorage.setItem(KEY, slug); } catch { /* private window or blocked storage: Studio just opens on its default */ }
}

/**
 * The Studio agency the map is on (#1660): of the listed agencies whose area holds the map's centre from the address
 * (?lat=&lon=), the one whose own centre is nearest, else null. The catalog's areas are coarse boxes around each centre
 * (Guelph's box holds Hamilton's downtown), so the nearest centre decides, not the smallest box: a map on Hamilton opens
 * Hamilton, on Toronto TTC (not YRT), on Guelph Guelph. An address without an agency opens on this before the remembered one.
 * CIV-5715: an address with no ?lat=&lon= reads the view the map opens on instead (the saved view, regionView), since Studio
 * keeps that view (CIV-4911): /studio/live over Milton opened the remembered YRT with YRT in a corner, not Brampton.
 */
export function studioAgencyInView(
  search: string,
  agencies: ReadonlyArray<{ slug: string; bbox?: [number, number, number, number]; center?: [number, number] }>,
  listed: ReadonlySet<string> | null,
): string | null {
  const at = mapCentre(search);
  if (!at) return null;
  const { lat, lon } = at;
  let best: { slug: string; d: number } | null = null;
  for (const a of agencies) {
    if (!a.bbox || !a.center || (listed && !listed.has(a.slug))) continue;
    const [s, w, n, e] = a.bbox;
    if (lat < s || lat > n || lon < w || lon > e) continue;
    const d = metresBetween({ lat, lon }, { lat: a.center[0], lon: a.center[1] });
    if (!best || d < best.d) best = { slug: a.slug, d };
  }
  return best?.slug ?? null;
}

/** The centre the map opens on: the address's ?lat=&lon=, else the saved view (CIV-5715), else none (a first visit). */
export function mapCentre(search: string, saved: { lat: number; lon: number } | null = getSavedView()): { lat: number; lon: number } | null {
  // CIV-6349: read through urlSchema, whose lat and lon checks hold both to the globe's range.
  const { lat, lon } = readLink(search, { lat: MAP_URL.lat, lon: MAP_URL.lon });
  if (lat != null && lon != null) return { lat, lon };
  return saved ? { lat: saved.lat, lon: saved.lon } : null;
}

/**
 * CIV-4420 (#2268): the agency a Studio page opens on when the address names none: the listed agency the map is on, else
 * any catalog agency the map is on (Calgary, which no Studio page lists, then reads "no Live data" for Calgary), else null.
 * Before, a map on an unlisted agency fell through to the remembered one: Live and Fleet over Calgary opened YRT.
 */
export function studioAgencyAtMap(
  search: string,
  agencies: ReadonlyArray<{ slug: string; bbox?: [number, number, number, number]; center?: [number, number] }>,
  listed: ReadonlySet<string>,
): string | null {
  return studioAgencyInView(search, agencies, listed) ?? studioAgencyInView(search, agencies, null);
}

/**
 * CIV-5797: the agency an open Studio page moves to when the map's centre has left the one it shows (Ryan: Live opened over
 * Buffalo on the NFTA's no-data note, panned to Toronto, and the note stayed), else null. `centre`: the agencies whose area
 * holds the map's centre (centreAgencySlugs, the source the map's Now clock reads); `centreMoved`: the centre is no longer
 * the one the agency was shown at, so a pick from the Agencies menu holds until the map moves to another agency's area;
 * `atMap`: studioAgencyAtMap at the centre now. Over no agency (a lake), none.
 */
export function studioAgencyToFollow(shown: string, centre: readonly string[], centreMoved: boolean, atMap: string | null): string | null {
  if (centre.length === 0 || centre.includes(shown) || !centreMoved) return null;
  return atMap && atMap !== shown ? atMap : null;
}

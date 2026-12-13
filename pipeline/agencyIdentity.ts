/**
 * CIV-3282 / #1983: is an agency's feed really that agency's? Twelve mix-ups in a few months (#218, #221, #615, #621,
 * #633, #825, #1500, #1593, #1594, #1793, #1834, #1982) shipped another agency's routes, or the right routes at the
 * wrong place, under a slug. Three checks, all pure so the gate, the audit and the CI guard share them:
 *
 *   wrongPlace       the config's center is far from every stop the feed has (Sarasota's slug holding Brevard's
 *                    routes, #1982; Saint-Malo on Rennes's feed, #1593; a center in Marin County, #825)
 *   feedNameMismatch the feed's agency_name shares no word with any of the config's names (#1834, #615)
 *   sharedFeeds      two configs read one feed URL without each picking its own agency or modes out of it (#621)
 *
 * The release diff gate (releaseDiff.ts) holds wrong-place red; a name mismatch is listed yellow, since operators and
 * cities often publish under a name riders never see. The CI guard (pipeline/__tests__/agencyIdentity.guard.test.ts)
 * fails when two visible configs share a feed. `npm run audit-agency-identity` runs all three over the live release.
 */
import { pointsExtent } from '../shared/agencyBbox.js';
import { nearestPointKm, type LatLon } from '../shared/agencyPlace.js';
import { agencyShowsPublicly, type ShowsSetting } from '../shared/agencyShows.js';

/**
 * How far (km) a config center outside its stops' extent may sit from the nearest stop. Calibrated on the live release
 * of 2026-11-29 (audit-agency-identity): see docs/operations/DATA_REPROCESSING.md § Agency identity checks.
 */
export const HOME_MAX_KM = 25;

export type { LatLon } from '../shared/agencyPlace.js';
export { nearestPointKm };

/** A usable [lat, lon] config center, or null (missing, [0, 0], out of range). */
export function configCenter(center: unknown): LatLon | null {
  if (!Array.isArray(center) || center.length < 2) return null;
  const [lat, lon] = center.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return [lat, lon];
}

export interface HomeCheck {
  /** Distance (km) from the config center to the nearest stop; null with no stops. */
  nearestKm: number | null;
  /** The config center lies inside the stops' own extent (a long line or ferry network whose center is its middle). */
  insideExtent: boolean;
}

/** Where the config center sits against the stops ([lat, lon]). */
export function homeCheck(center: LatLon, points: readonly LatLon[]): HomeCheck {
  const extent = pointsExtent(points);
  const insideExtent = !!extent && center[0] >= extent[0] && center[0] <= extent[2] && center[1] >= extent[1] && center[1] <= extent[3];
  return { nearestKm: nearestPointKm(center, points), insideExtent };
}

/**
 * The wrong-place finding, or null: the config center is outside the stops' extent and more than HOME_MAX_KM from every
 * stop. A center inside the extent passes, however far from a stop: BC Ferries' and Ontario Northland's centers are the
 * middle of networks hundreds of km across.
 */
export function wrongPlace(center: LatLon | null, home: HomeCheck | null, maxKm = HOME_MAX_KM): string | null {
  if (!center || !home || home.nearestKm == null || home.insideExtent || home.nearestKm <= maxKm) return null;
  return `the nearest stop is ${Math.round(home.nearestKm)} km from the agency's configured center (${center[0]}, ${center[1]}), outside the area its stops cover; `
    + 'the feed is likely another agency\'s, or the center is wrong';
}

/** Stop points ([lat, lon]) from a stops.json artifact ({ id: { lat, lon } }). */
export function stopsJsonPoints(stopsJson: string | null): LatLon[] {
  if (!stopsJson) return [];
  const parsed = JSON.parse(stopsJson) as Record<string, { lat?: unknown; lon?: unknown } | null>;
  const points: LatLon[] = [];
  for (const stop of Object.values(parsed)) {
    const lat = Number(stop?.lat);
    const lon = Number(stop?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lon)) points.push([lat, lon]);
  }
  return points;
}

/**
 * Words that say nothing about which agency it is: generic transit words, legal forms, and short connectives in the
 * languages Atlas covers. Two names that share only these do not match.
 */
const GENERIC_WORDS = new Set([
  'transit', 'transportation', 'transport', 'transports', 'authority', 'agency', 'commission', 'district', 'department',
  'dept', 'system', 'systems', 'service', 'services', 'regional', 'region', 'area', 'county', 'city', 'town', 'village',
  'municipal', 'metropolitan', 'metro', 'public', 'bus', 'buses', 'line', 'lines', 'rail', 'railway', 'express',
  'shuttle', 'trolley', 'ride', 'rides', 'rider', 'mobility', 'network', 'company', 'corporation', 'corp', 'inc', 'llc',
  'ltd', 'co', 'of', 'the', 'and', 'for', 'in', 'at', 'de', 'du', 'des', 'la', 'le', 'les', 'el', 'los', 'las', 'del',
  'et', 'y', 'e', 'di', 'da', 'van', 'der', 'und', 'reseau', 'urbain', 'urbains', 'communaute', 'agglomeration',
  'agglo', 'transporte', 'transportes', 'st', 'saint', 'sainte', 'north', 'south', 'east', 'west', 'central', 'greater',
]);

/** Lower-case, accent-free words of a name; camel case splits too ("MetroWest" is metro, west). */
function words(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Connectives an acronym leaves out ("Société de transport de Montréal" is STM). */
const CONNECTIVES = new Set(['of', 'the', 'and', 'for', 'in', 'at', 'de', 'du', 'des', 'la', 'le', 'les', 'el', 'los', 'las', 'del', 'et', 'y', 'e', 'di', 'da', 'van', 'der', 'und']);

/** The words of a name that tell agencies apart (GENERIC_WORDS dropped), plus its initials when it has 2+ words. */
function nameKeys(name: string): Set<string> {
  const all = words(name);
  const keys = new Set(all.filter(word => !GENERIC_WORDS.has(word) && word.length > 1));
  if (all.length >= 2) keys.add(all.map(word => word[0]).join(''));
  const content = all.filter(word => !CONNECTIVES.has(word));
  if (content.length >= 2) keys.add(content.map(word => word[0]).join(''));
  // A single-word name may itself be an acronym ("SCAT", "RTD"): keep it whole even if short.
  if (all.length === 1 && all[0].length > 1) keys.add(all[0]);
  return keys;
}

/** A name with everything but letters and digits removed ("Sun Tran" and "SunTran" are both suntran). */
const compact = (name: string): string => words(name).join('');

/** Shortest key that may match inside a run-together name ("saumuragglobus" holds saumur, "grandole" holds dole). */
const MIN_INNER_KEY = 4;

/** True when either name holds a distinguishing key of the other, as a word or run together. */
function namesMatch(a: string, b: string): boolean {
  const keysA = nameKeys(a);
  const keysB = nameKeys(b);
  for (const key of keysA) if (keysB.has(key)) return true;
  const [flatA, flatB] = [compact(a), compact(b)];
  if (flatA && flatA === flatB) return true;
  // A whole name run together inside the other ("T-Line" in "Texarkana T-Line"), unless it is only generic words.
  const distinct = (name: string) => words(name).some(word => !GENERIC_WORDS.has(word));
  if (flatA.length >= MIN_INNER_KEY && distinct(a) && flatB.includes(flatA)) return true;
  if (flatB.length >= MIN_INNER_KEY && distinct(b) && flatA.includes(flatB)) return true;
  for (const key of keysA) if (key.length >= MIN_INNER_KEY && flatB.includes(key)) return true;
  for (const key of keysB) if (key.length >= MIN_INNER_KEY && flatA.includes(key)) return true;
  return false;
}

/**
 * The feedNameMismatch finding: a message when no feed agency_name shares a distinguishing word (or acronym) with any
 * config name, else null. Null too when either side has no name, since there is nothing to compare.
 */
export function feedNameMismatch(configNames: Array<string | null | undefined>, feedNames: Array<string | null | undefined>): string | null {
  const own = configNames.filter((n): n is string => !!n && !!n.trim());
  const feed = feedNames.filter((n): n is string => !!n && !!n.trim());
  if (!own.length || !feed.length) return null;
  if (feed.some(f => own.some(o => namesMatch(o, f)))) return null;
  return `the feed's agency_name (${feed.slice(0, 3).join('; ')}${feed.length > 3 ? '; ...' : ''}) shares no word with the config's names (${own.join('; ')})`;
}

/** The names a config is known by, for feedNameMismatch: official, common, short and long names, qualifier, parent, cities. */
export function configNames(config: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const key of ['officialName', 'name', 'commonName', 'shortName', 'longName', 'nameQualifier', 'parentAgency', 'agencyName']) {
    if (typeof config[key] === 'string') names.push(config[key] as string);
  }
  if (Array.isArray(config.cities)) {
    // "Sarasota, Florida" names Sarasota; the state is too broad to count.
    for (const city of config.cities) if (typeof city === 'string') names.push(city.split(',')[0]);
  }
  return names;
}

/** A feed URL with the parts that don't change which file it is (scheme, trailing slash, case of the host) removed. */
export function normalizeFeedUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    return `${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}${parsed.search}`;
  } catch {
    return url.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
}

export interface FeedConfig {
  slug: string;
  feedUrl?: unknown;
  agencyId?: unknown;
  agencyName?: unknown;
  routeTypes?: unknown;
  preprocess?: unknown;
  shows?: ShowsSetting;
  staged?: unknown;
}

/**
 * What a config takes out of its feed: its agency_id / agency_name filter, route types and preprocess step. Two configs
 * on one URL with different picks split the feed on purpose (Telluride's agencies, Seattle Streetcar, Mexico City).
 */
function feedPick(config: FeedConfig): string {
  return JSON.stringify([config.agencyId ?? null, config.agencyName ?? null, config.routeTypes ?? null, config.preprocess ?? null]);
}

/** Groups of 2+ configs that read the same feed URL and take the same thing out of it: one network under two slugs (#621). */
export function sharedFeeds(configs: FeedConfig[]): Array<{ feedUrl: string; slugs: string[] }> {
  const byFeed = new Map<string, FeedConfig[]>();
  for (const config of configs) {
    if (typeof config.feedUrl !== 'string' || !config.feedUrl.trim()) continue;
    const key = normalizeFeedUrl(config.feedUrl);
    byFeed.set(key, [...(byFeed.get(key) ?? []), config]);
  }
  const groups: Array<{ feedUrl: string; slugs: string[] }> = [];
  for (const [feedUrl, members] of byFeed) {
    const byPick = new Map<string, string[]>();
    for (const member of members) byPick.set(feedPick(member), [...(byPick.get(feedPick(member)) ?? []), member.slug]);
    for (const slugs of byPick.values()) if (slugs.length > 1) groups.push({ feedUrl, slugs: slugs.sort() });
  }
  return groups.sort((a, b) => a.slugs[0].localeCompare(b.slugs[0]));
}

/**
 * The shared feeds riders would see twice: groups with 2+ visible configs. Hiding the copy is the settled fix (#621 hid
 * southportlandme), so a group with at most one visible member passes.
 */
export function visibleSharedFeeds(configs: FeedConfig[]): Array<{ feedUrl: string; slugs: string[] }> {
  const hidden = new Set(configs.filter(c => !agencyShowsPublicly({ slug: c.slug, shows: c.shows, staged: !!c.staged })).map(c => c.slug));
  return sharedFeeds(configs).filter(group => group.slugs.filter(slug => !hidden.has(slug)).length > 1);
}

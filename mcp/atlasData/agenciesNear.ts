import { agencyGroupName, groupAgencies, groupHome } from '../../shared/agencyGroups';
import type { McpAgency, McpStop } from '../../shared/mcpStore';
import { metresBetween, withinMetresOfAny } from '../../shared/geoDistance';
import { nearestPointKm, placePoints, thinPlacePoints } from '../../shared/agencyPlace';
import { placesNamed, plainText, sameRegion, type Place } from '../places';
import { AGENCIES_NEAR_DEFAULT_KM, ALONG_ROUTE_METRES } from '../../shared/rules/limits';
import { stopMatchText } from '../../shared/stopNameText';
import { cityAndStop, commonStopNames, stopSites } from './commonStopNames';
import { availableAgencies, caseExactOwnNameWinner, excludedCatalog, findAgency, publicAgencies } from './catalog';
import { store } from './state';
import { MCP_ANSWER_NOTES } from '../answerNotes';
import { cutList } from '../listCut.js';
import { placeStops, wholeNameFirst } from './stopsNear';

/** CIV-3289: an agency's thinned place points (its stops and route line ends), made from its route file. Empty with no route data. */
export async function agencyPlacesOf(slug: string): Promise<Array<[number, number]>> {
  const [features, stops] = await Promise.all([store.routeFeatures(slug), store.stops(slug)]);
  if (!features && !stops) return [];
  return thinPlacePoints(placePoints((stops ?? []).map(s => [s.lat, s.lon] as const), (features ?? []) as Array<{ geometry?: { type?: string; coordinates?: unknown } | null }>));
}

/** The most agencies whose places are made from their files when each one is a paid read. */
const PLACES_FROM_FILES_MAX = 25;

/**
 * Each agency's place points by slug: the split release's ready-made file, or, for a store with route files and no such
 * file (tests, opt-in disk folders), made from them. A split release built before the file has none, so every agency
 * is measured from its centre, as before, rather than reading each agency's stops on every call.
 */
async function agencyPlaces(slugs: string[]): Promise<Record<string, Array<[number, number]>>> {
  if (store.agencyPlaces) return (await store.agencyPlaces()) ?? {};
  // CIV-7818: a script's own copy of the release reader without agencyPlaces opened every agency's files, 651 paid reads a run.
  if (slugs.length > PLACES_FROM_FILES_MAX && !store.freeReads) throw new Error(`This store can't give each agency's places, so it would open the stops of all ${slugs.length} agencies, a paid read each. Pass the places reader through from the release's own store.`);
  const out: Record<string, Array<[number, number]>> = {};
  for (const slug of slugs) {
    const points = await agencyPlacesOf(slug);
    if (points.length) out[slug] = points;
  }
  return out;
}

interface StopInCity { lat: number; lon: number; stop: string; agency: string }
/**
 * A stop typed with its city ("Union Station, Toronto"), read at the agencies serving that city, its own first (CIV-5279), all of them together
 * (CIV-7436): `found` where they have one such place between them, else the city and the `places` found there, to measure from the city and say so.
 */
async function readStopInCity(query: string): Promise<{ city: Place; stop: string; split: boolean; found: StopInCity | null; places: string[]; serving: McpAgency[] } | null> {
  const asked = cityAndStop(query);
  if (!asked?.stop) return null;
  const { stop, city, split, orRegion } = asked;
  const inCity = (c: string) => { const parts = c.split(',').map(p => p.trim()); return plainText(parts[0]) === plainText(city.name) && sameRegion(parts[parts.length - 1], city.region); };
  const serving = (await availableAgencies()).filter(a => (a.cities ?? []).some(inCity)).sort((x, y) => Number(inCity(y.cities![0])) - Number(inCity(x.cities![0])));
  // Every one of them is read: "no stop" and "the only one" are said of the whole city. A word overlap is no match; a name people use is.
  const lists = await Promise.all(serving.map(async a => {
    const { stops, seeds, overlap } = await placeStops(a, stop);
    return (overlap ? commonStopNames(stops, stop) : seeds).map(s => ({ ...s, agency: a.name }));
  }));
  // A stop named just that comes before one whose name only holds it, whichever agency has it (Boston's Harvard, not Brockton's Harvard St).
  const sites = stopSites(wholeNameFirst(lists.flat(), stop));
  // Only a stop found there says the city was meant, where the words could mean something else: with no comma ("Times Square New York" is not
  // in York, Pennsylvania), or a province's name ("Elmvale, Ontario" is not in Ontario, California), which needs the stop's whole name.
  if ((split || orRegion) && sites.length !== 1) return null;
  if (orRegion && !sites[0].some(s => stopMatchText(s.name) === stopMatchText(stop))) return null;
  // The timetable's own name for it, the shortest where its platforms differ, never the words typed.
  const nameOf = (site: (typeof sites)[number]) => site.reduce((a, b) => (b.name.length < a.name.length ? b : a));
  if (sites.length !== 1) return { city, stop, split, serving, found: null, places: sites.map(nameOf).map(s => `${s.name} (${s.agency})`) };
  const { name: stopName, agency } = nameOf(sites[0]);
  const mean = (of: (s: McpStop) => number) => sites[0].reduce((n, s) => n + of(s), 0) / sites[0].length;
  return { city, stop, split, serving, places: [], found: { lat: mean(s => s.lat), lon: mean(s => s.lon), stop: stopName, agency } };
}
/** The one stop of that name in the city typed with it; null where there is none, several, or no city. */
export const stopInCity = async (query: string): Promise<StopInCity | null> => (await readStopInCity(query))?.found ?? null;
/**
 * Whether the words are a stop's name with its city, one place there or several: list_agencies then lists the agencies near it, or says which
 * places it could be. `guessed` are agencies the words only resemble: as in agenciesNear, a stop typed with a comma comes before them ("Main
 * Street, Toronto" fits MST in Monterey), and several places only where none of them serves that city ("Metro, Los Angeles").
 */
export async function namesStopInCity(query: string, guessed: readonly string[] = []): Promise<boolean> {
  const typed = await readStopInCity(query);
  if (!typed) return false;
  if (typed.found) return !guessed.length || !typed.split;
  return typed.places.length > 0 && !typed.serving.some(a => guessed.includes(a.slug));
}

/**
 * Agencies whose centre is within `km` of a place. An agency's exact name measures from its area's centre; otherwise a
 * city (#1699: "Washington DC", "Arlington, Virginia", "Bethesda"), then the nearest name match among agencies, then a
 * city an agency lists. `centredOn` says which it used, and `note` names the other places or agency the name could mean.
 * `here` is false for an agency this server has no schedules for (#1687: the hosted pilot carries 8).
 */
export async function agenciesNear(query: string, km = AGENCIES_NEAR_DEFAULT_KM) {
  const q = query.trim().toLowerCase();
  const all = await publicAgencies();
  const meta = await store.meta();
  const exactAgencies = all.filter(a => a.slug === q || a.name.toLowerCase() === q || (meta.get(a.slug)?.shortName ?? '').toLowerCase() === q);
  // CIV-4786: an exact tie the name as typed settles (caseExactOwnNameWinner, as findAgency does); any other tie keeps
  // the first match and says the others it also matches, as the places branch below does.
  const winner = exactAgencies.length > 1 ? caseExactOwnNameWinner(query, exactAgencies, a => meta.get(a.slug)?.shortName ?? '') : null;
  const exactAgency = winner ?? exactAgencies[0] ?? null;
  const places = exactAgency ? [] : placesNamed(query);
  // A stop there with its city after a comma comes before an agency's name ("Main Street, Toronto" fits MST in Monterey); with no comma, after.
  const typed = exactAgency || places.length ? null : await readStopInCity(query);
  // Several stops hold "Metro" in Los Angeles: an agency of that city by the name is what was meant.
  const ownAgency = typed && !typed.found ? await findAgency(query, all).catch(() => null) : null;
  let centre: [number, number] | null = null, centredOn = '', near = query;
  const notes: string[] = [];
  const fromTyped = () => {
    if (!typed) return;
    const { name, region, lat, lon } = typed.city;
    if (typed.found) { centre = [typed.found.lat, typed.found.lon]; centredOn = `the stop ${typed.found.stop} (${typed.found.agency})`; notes.push(MCP_ANSWER_NOTES.stopCityNotRecorded); return; }
    centre = [lat, lon]; near = `${name}, ${region}`; centredOn = `the city of ${near}`;
    notes.push(MCP_ANSWER_NOTES.stopNotInCity(typed.stop, near, cutList(typed.places, 4).rows, typed.places.length));
  };
  if (exactAgency) {
    centre = exactAgency.center ?? null; near = exactAgency.name; centredOn = `the centre of ${exactAgency.name}'s area`;
    if (exactAgencies.length > 1 && !winner) {
      const others = exactAgencies.filter(a => a !== exactAgency);
      notes.push(`"${query}" also matches ${others.length === 1 ? 'the agency' : 'agencies'} ${others.map(a => a.name).join('; ')}; to measure from its area instead, give its full name.`);
    }
  } else if (places.length) {
    const [p, ...others] = places;
    centre = [p.lat, p.lon]; near = `${p.name}, ${p.region}`; centredOn = `the city of ${near}`;
    if (others.length) notes.push(`"${query}" is also ${cutList(others, 4).rows.map(o => `${o.name}, ${o.region}`).join('; ')}. This used the largest; name the state or province to choose another.`);
    const agency = await findAgency(query, all).catch(() => null);
    if (agency) notes.push(`"${query}" also matches the agency ${agency.name}; to measure from its area instead, give its full name.`);
  } else if (typed?.found ? !typed.split : typed?.places.length && !typed.serving.some(a => a.slug === ownAgency?.slug)) {
    fromTyped();
  } else {
    const anchor = await findAgency(query, all);
    const byCity = all.find(a => (a.cities ?? []).some(c => c.toLowerCase().split(',')[0] === q));
    const from = anchor ?? byCity;
    centre = from?.center ?? null;
    if (from) { near = anchor?.name ?? query; centredOn = `the centre of ${from.name}'s area`; }
    else fromTyped();
  }
  if (!centre) return null;
  const at = { lat: centre[0], lon: centre[1] };
  const have = new Set((await availableAgencies()).map(a => a.slug));
  // CIV-3289: to the agency's nearest stop or route line end, so a corridor (ACE at Livermore, Hudson Link at White
  // Plains) counts where it runs, not only near its area centre. An agency with no route data here uses its centre.
  const placePointsBySlug = await agencyPlaces([...have]);
  const dist = (m: McpAgency) => {
    const points = placePointsBySlug[m.slug];
    if (points?.length) return nearestPointKm([at.lat, at.lon], points) ?? Infinity;
    return m.center ? metresBetween(at, { lat: m.center[0], lon: m.center[1] }) / 1000 : Infinity;
  };
  // One entry per agency or region (shared/agencyGroups.ts): a parent's feeds are one row at its nearest feed's distance.
  const entries = groupAgencies(all).map(g => ({ name: agencyGroupName(g, a => a.name), region: groupHome(g).region ?? null, members: g.members, d: Math.min(...g.members.map(dist)), here: g.members.some(m => have.has(m.slug)) }));
  // CIV-5440 (Atlas-Internal#1691): the agencies left out by their data terms within the distance (from their area centre,
  // as no stops of theirs are served), so "near Poughkeepsie" says Dutchess County is held, as a name search does (#2135).
  const held = (await excludedCatalog()).map(a => ({ a, d: dist(a) })).filter(x => x.d <= km).sort((x, y) => x.d - y.d).map(x => x.a);
  return {
    near, centredOn, km, ...(notes.length ? { note: notes.join(' ') } : {}), serverHas: have.size, atlasHas: all.length,
    agencies: entries.filter(x => x.d <= km).sort((x, y) => x.d - y.d).map(x => ({ name: x.name, region: x.region, km: Math.round(x.d), here: x.here, members: x.members })),
    held,
  };
}

/** Place points are thinned to one per ~5 km cell, so an agency beside a route has one within this of the route's stops. */
const CANDIDATE_METRES = 8_000;

/**
 * #1518 (round 5 AG3): the other agencies on this server with a stop within ALONG_ROUTE_METRES of one of the route's stops
 * (STO in Gatineau beside OC Transpo's 7 downtown), so a question about a place's route names the other agencies there.
 * Agencies of the same group (shared/agencyGroups.ts) are left out: they are one network.
 */
export async function otherAgenciesAlong(agency: McpAgency, routeIds: readonly string[]): Promise<string[]> {
  const ids = new Set(routeIds);
  const own = ((await store.stops(agency.slug)) ?? []).filter(s => s.routeIds.some(id => ids.has(id)));
  if (!own.length) return [];
  const available = await availableAgencies();
  const groupOf = new Map(groupAgencies(available).flatMap(g => g.members.map(m => [m.slug, g] as const)));
  const ownGroup = groupOf.get(agency.slug);
  const places = await agencyPlaces(available.map(a => a.slug));
  // CIV-8201: every agency's every point is asked about here, so never by its exact nearest distance, which took over half the answer's computing.
  const nearRoute = withinMetresOfAny(own);
  const candidates = available.filter(m => m.slug !== agency.slug && groupOf.get(m.slug) !== ownGroup && (places[m.slug] ?? []).some(([lat, lon]) => nearRoute({ lat, lon }, CANDIDATE_METRES)));
  const out = new Set<string>();
  for (const m of candidates) {
    const theirs = (await store.stops(m.slug)) ?? [];
    if (theirs.some(t => nearRoute(t, ALONG_ROUTE_METRES))) out.add(agencyGroupName(groupOf.get(m.slug)!, x => x.name));
  }
  return [...out].sort();
}

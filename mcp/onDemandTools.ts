/**
 * on_demand_zones (CIV-2078): an agency's on-demand zones, or those covering or near a place, with each zone's hours,
 * pickup and trip rules. No booking details (Atlas is not a trip-planning tool; Ryan, 2026-11-24). It reads the published on-demand release the map reads (shared/onDemandData.ts,
 * beta bucket for now) and words every field as the map's zone card does (resolveOnDemandZone,
 * formatOnDemandHoursLines, onDemandPickupSentence). Local and hosted servers both serve it.
 */
import type * as GeoJSON from 'geojson';
import { DEFAULT_BETA_R2_PUBLIC_URL } from '../shared/rules/paths';
import { ON_DEMAND_PREFIX, ON_DEMAND_SCHEMA_VERSION, type OnDemandGeometry, type OnDemandIndex, type OnDemandIndexEntry, type OnDemandManifest } from '../shared/onDemandData';
import { formatOnDemandHoursLines, localDateIn, onDemandStopZoneNames, onDemandZonesInEffect, resolveOnDemandZone, type OnDemandServiceDetails } from '../shared/onDemandAvailability';
import { metresFrom, polygonsOf } from '../shared/zoneGeometry';
import { metresBetween } from '../shared/geoDistance';
import { MCP_POINTER_RECHECK_MS, NEARBY_SEARCH_METERS, ON_DEMAND_ZONES_MAX } from '../shared/rules/limits';
import { BETA_SERVICE_ROLLOUT_NOTICE, ON_DEMAND_NOT_MAPPED_NOTE, onDemandPickupSentence } from '../shared/noticeCopy';
import { ON_DEMAND_NOT_MAPPED } from '../shared/onDemandCoverage';
import * as data from './atlasData';
import { cutList, type Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { matchedStopsOf } from './matchedStops.js';
import { inputError } from '../shared/mcpInputError';

// The beta bucket's release, beta-only services included and each answer marked as beta (manager, 2026-11-21, option 1:
// the pilot is invite-only and no on-demand zone is public yet). Revisit when on-demand goes public (CIV-2078).
let BASE = `${DEFAULT_BETA_R2_PUBLIC_URL}/${ON_DEMAND_PREFIX}`;
/** Where the on-demand release is read from (tests, and a server told to read another bucket). */
let BETA = true;
export function useOnDemandBase(base: string, beta = BETA) { BASE = base.replace(/\/$/, ''); BETA = beta; cached = null; }
const SOURCE = "Atlas's published on-demand zones, the same the map draws, from each agency's own zone maps and pages.";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Atlas couldn't read its on-demand zones (${res.status}).`);
  return res.json() as Promise<T>;
}

/** The release is read once per version; the pointer is re-read when a call finds the cached one gone stale. */
let cached: { index: OnDemandIndex; geometry: Map<string, Promise<OnDemandGeometry>>; checkedAt: number } | null = null;

async function release() {
  if (cached && Date.now() - cached.checkedAt < MCP_POINTER_RECHECK_MS) return cached;
  const manifest = await getJson<OnDemandManifest>(`${BASE}/manifest.json`);
  if (manifest.schemaVersion !== ON_DEMAND_SCHEMA_VERSION) throw new Error('Atlas can’t read this on-demand release yet.');
  if (cached?.index.version === manifest.version) return (cached = { ...cached, checkedAt: Date.now() });
  const index = await getJson<OnDemandIndex>(`${BASE}/${manifest.indexKey}`);
  return (cached = { index, geometry: new Map(), checkedAt: Date.now() });
}

function geometryOf(r: NonNullable<typeof cached>, entry: OnDemandIndexEntry) {
  let p = r.geometry.get(entry.slug);
  if (!p) {
    p = getJson<OnDemandGeometry>(`${BASE}/v/${r.index.version}/${entry.geometryKey}`);
    p.catch(() => r.geometry.delete(entry.slug));
    r.geometry.set(entry.slug, p);
  }
  return p;
}

/** The metres between two zones' outlines (0 when they touch or overlap), measured from each outline's corners. */
function metresBetweenZones(a: GeoJSON.Geometry | null, b: GeoJSON.Geometry | null): number {
  const corners = (g: GeoJSON.Geometry | null) => polygonsOf(g).flat(2).map(([lon, lat]) => ({ lat, lon }));
  let best = Infinity;
  for (const [from, to] of [[a, b], [b, a]] as const) for (const c of corners(from)) best = Math.min(best, metresFrom(c, to) ?? Infinity);
  return best;
}

/** #2247 (CIV-4385): a zone the agency publishes no hours for says so, rather than leaving the hours out. */
const NO_HOURS = "Atlas has no hours for this zone: the agency's zone map and page give none. Say so; don't guess them.";

/**
 * Atlas-Internal#1820 (CIV-5353 b3): a zone note naming a holiday rule is the zone data's own note; sent only where the
 * note names one, so an answer passes it on as that note and carries no holiday rule to a fixed route.
 */
export const holidayHoursNote = (note: string | null | undefined) =>
  note && (/holiday|christmas|thanksgiving|easter|statutory/i.test(note) || /[A-Z][\w.'’]* Day\b/.test(note)) ? { hoursNoteNote: MCP_ANSWER_NOTES.zoneHolidayNote } : {};

/** One zone as the map's zone card words it. */
function zoneText(service: OnDemandServiceDetails, areaName: string | undefined) {
  const z = resolveOnDemandZone(service, areaName);
  const hours = formatOnDemandHoursLines(z.availability).map(l => l.text);
  const out = {
    zone: areaName ?? z.serviceName ?? null,
    service: z.serviceName ?? null,
    // #2344 (CIV-4973): a zone with a known last day says the date, not just that it ends "after its last day".
    // CIV-6644 (#1837): ahead of its hours and hours note, so an older "expected to end" note never reads in its place.
    ...(z.lastDay ? { lastDay: z.lastDay, lastDayNote: MCP_ANSWER_NOTES.zoneLastDay(z.lastDay) } : {}),
    serviceHours: hours.length ? hours : z.serviceHours ?? null,
    ...(z.hoursNote ? { hoursNote: z.hoursNote, ...holidayHoursNote(z.hoursNote) } : {}),
    ...(!hours.length && !z.serviceHours && !z.hoursNote ? { noHours: NO_HOURS } : {}),
    pickup: onDemandPickupSentence(service, areaName),
    tripRules: z.tripRules ?? null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v != null));
}

/**
 * CIV-6143: a zone fact or note every entry carries alike, where more than one entry would otherwise repeat it, is given
 * once at the top of the answer instead (CIV-6134: the hours note's explainer with it). Part 2: facts too (King County's
 * pickup and trip rules on 7 of 7 entries). A note's explainer goes with its note; the zone's own name and distance stay.
 */
const ZONE_FIELD_SETS: ReadonlyArray<readonly string[]> = [['hoursNote', 'hoursNoteNote'], ['lastDay', 'lastDayNote']];
const ZONE_OWN_FIELDS = new Set(['zone', 'zones', 'covers', 'metresAway']);

/** The facts and notes every entry carries alike, as the top of the answer gives them; empty when none is shared. */
function sharedZoneNotes(entries: ReadonlyArray<Record<string, unknown>>): Record<string, unknown> {
  const first = entries[0];
  if (entries.length < 2 || !first) return {};
  const shared: Record<string, unknown> = {};
  const setOf = (k: string) => ZONE_FIELD_SETS.find(set => set.includes(k)) ?? [k];
  for (const k of Object.keys(first)) {
    const keys = setOf(k);
    if (ZONE_OWN_FIELDS.has(k) || k !== keys[0] && first[keys[0]] !== undefined) continue;
    const lead = first[keys[0]];
    if (lead == null || lead === '') continue;
    if (entries.every(e => keys.every(f => JSON.stringify(e[f]) === JSON.stringify(first[f])))) for (const f of keys) if (first[f] !== undefined) shared[f] = first[f];
  }
  return shared;
}

/** The entries with the shared notes taken off, already given at the top; a note only some entries carry stays on them. */
function withoutSharedNotes(entries: ReadonlyArray<Record<string, unknown>>, shared: Record<string, unknown>) {
  const drop = new Set(Object.keys(shared));
  return drop.size ? entries.map(e => Object.fromEntries(Object.entries(e).filter(([k]) => !drop.has(k)))) : entries;
}

/**
 * CIV-6644 (#1837): the zones with a known last day, named first in a list answer, so a date nested deep in a long list
 * (Edmonton's Glenora East, 17 groups down) is carried.
 */
function zonesEnding(entries: ReadonlyArray<Record<string, unknown>>) {
  const ending = entries.filter(e => typeof e.lastDay === 'string').map(e => ({ ...('zones' in e ? { zones: e.zones } : { zone: e.zone }), lastDay: e.lastDay as string }));
  return ending.length ? { zonesEnding: ending } : {};
}

/**
 * #2247 (CIV-4385): zones with the same service, hours and rules listed once with all their names (Edmonton's ~100 zones),
 * at most ON_DEMAND_ZONES_MAX entries; the rest are named without their hours, to ask for by place.
 */
export function groupedZones(list: ReadonlyArray<Record<string, unknown>>) {
  const groups = new Map<string, { names: string[]; details: Record<string, unknown> }>();
  for (const { zone, ...details } of list) {
    const k = JSON.stringify(details);
    const g = groups.get(k) ?? groups.set(k, { names: [], details }).get(k)!;
    if (zone != null) g.names.push(String(zone));
  }
  const entries = [...groups.values()].map(g => (g.names.length > 1 ? { zones: g.names, ...g.details } : { ...(g.names.length ? { zone: g.names[0] } : {}), ...g.details }));
  // Atlas-Internal#1837: a zone with a last day is never cut, so its hours are there beside the date (Glenora West was 21st).
  const cut = cutList([...entries.filter(e => 'lastDay' in e), ...entries.filter(e => !('lastDay' in e))], ON_DEMAND_ZONES_MAX);
  const listed = entries.filter(e => cut.rows.includes(e));
  // CIV-6746: the zones past the cut are still named, so a question about one (Edmonton's 65 St & 106 Ave) isn't told there is none.
  const zonesOf = (e: (typeof entries)[number]): string[] => ('zones' in e ? (e.zones as string[]) : 'zone' in e ? [e.zone as string] : []);
  const past = entries.filter(e => !cut.rows.includes(e));
  const left = past.reduce((n, e) => n + Math.max(1, zonesOf(e).length), 0), pastNames = past.flatMap(zonesOf);
  const shared = sharedZoneNotes(entries);
  return {
    zoneCount: list.length, ...zonesEnding(entries), ...shared, zones: withoutSharedNotes(listed, shared),
    ...(left ? { more: MCP_ANSWER_NOTES.moreZones(left, pastNames) } : {}),
  };
}

/**
 * Every name a service in the release answers to, as list_agencies finds it: its agency's name, slug and short name,
 * its own slug, its service name, and the places it serves. A service of an agency with fixed routes has no agency
 * object in the release, and answers to its slug and service name alone here.
 */
function onDemandNames(s: OnDemandIndexEntry): string[] {
  const a = s.agency as { cities?: unknown; displayArea?: unknown; shortName?: unknown; slug: string; name: string } | undefined;
  const cities = Array.isArray(a?.cities) ? a.cities.map(c => String(c).split(',')[0].trim()) : [];
  return [
    ...(a ? [a.name, a.slug] : []),
    s.slug,
    ...(typeof a?.shortName === 'string' ? [a.shortName] : []),
    ...(s.area?.serviceName ? [String(s.area.serviceName)] : []),
    ...cities,
    ...(typeof a?.displayArea === 'string' ? [a.displayArea] : []),
  ];
}

/** One wording for every "several agencies" refusal here, naming the choices the same way each time. */
const severalAgencies = (query: string, names: string[]) => inputError(`"${query}" has on-demand service from several agencies: ${names.join('; ')}. Call again with one of them.`);

/**
 * #2073: an on-demand-only agency asked for by the city it serves ("Twin Falls" for Ride TFT), as list_agencies finds it:
 * its cities and display area, where a word starts. Only when no agency name matched; two in one city are asked about.
 */
export function onDemandOnlyInPlace(services: readonly OnDemandIndexEntry[], query: string): OnDemandIndexEntry | undefined {
  const places = (s: OnDemandIndexEntry) => {
    const a = s.agency as { cities?: unknown; displayArea?: unknown } | undefined;
    const cities = Array.isArray(a?.cities) ? a.cities.map(c => String(c).split(',')[0].trim()) : [];
    return [...cities, ...(typeof a?.displayArea === 'string' ? [a.displayArea] : [])];
  };
  const hits = services.filter(s => s.agency && places(s).some(p => data.hasWordsAt(p, query)));
  if (hits.length > 1) throw severalAgencies(query, hits.map(s => s.agency!.name));
  return hits[0];
}

/**
 * #1192: the on-demand-only agencies (no fixed-route schedule, so no catalog entry) a name or place asked about matches, read
 * from the same on-demand release on_demand_zones reads, so list_agencies and find_route never call one "not in Atlas"
 * (Airdrie Hello To Go, Chandler Flex). Matched where a word starts in its name, short name, service name or places.
 * Empty when the release can't be read, so the lookups answer as before.
 */
export async function onDemandOnlyAgencies(query: string): Promise<Array<{ slug: string; name: string; region: string | null }>> {
  const q = query.trim();
  if (!q) return [];
  const r = await release().catch(() => null);
  if (!r) return [];
  return r.index.services
    .filter(s => s.agency && (s.public || BETA) && onDemandNames(s).some(n => data.hasWordsAt(n, q)))
    .map(s => ({ slug: s.agency!.slug, name: s.agency!.name, region: typeof s.agency!.region === 'string' ? s.agency!.region : null }));
}

/** CIV-4737: the zones a place answer leaves out, named, so an answer never guesses at their service. */
const otherZones = (names: Array<string | undefined>) => {
  const named = names.filter((n): n is string => !!n);
  return named.length ? { otherZones: cutList(named, ON_DEMAND_ZONES_MAX).rows, otherZonesNote: MCP_ANSWER_NOTES.otherZonesNotListed(named.length) } : {};
};

/** A stop feature's point, as the stop lookups hold one. */
const pointOf = (f: GeoJSON.Feature) => { const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates; return { lat, lon }; };

export const onDemandHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  on_demand_zones: async ({ agency: q, place, metres }) => {
    const query = String(q ?? '').trim();
    const r = await release();
    const allAgencies = await data.publicAgencies();
    let catalogAgency = await data.findAgency(query, allAgencies);
    const foundAgency = catalogAgency;
    // An agency that runs only on-demand has no fixed-route entry; the release lists it with its own name.
    let entry = foundAgency
      ? r.index.services.find(s => s.slug === foundAgency.slug)
      : r.index.services.find(s => s.agency && (s.slug === query.toLowerCase() || s.agency.name.toLowerCase().includes(query.toLowerCase())))
        ?? onDemandOnlyInPlace(r.index.services, query);
    if (!entry && !catalogAgency) {
      // Asked by the service's own name ("ETS On Demand", "StAT On-Demand"), as list_agencies finds it through the
      // same names. A service of an agency with fixed routes has no agency object in the release, so its catalog
      // agency is the one with its slug, as when the agency itself is named.
      // A hyphen, slash or space reads the same here ("ETS On-Demand" for "ETS On Demand"), as the service name is
      // paraphrased either way; beta-only services stay hidden on a server that does not serve beta.
      const foldSeparators = (t: string) => t.replace(/[-/\s]+/g, ' ');
      const hits = r.index.services.filter(s => (s.public || BETA) && onDemandNames(s).some(n => data.hasWordsAt(foldSeparators(n), foldSeparators(query))));
      if (hits.length > 1) throw severalAgencies(query, hits.map(s => s.agency?.name ?? s.area?.serviceName ?? s.slug));
      const hit = hits[0];
      entry = hit;
      if (hit && !hit.agency) catalogAgency = allAgencies.find(a => a.slug === hit.slug) ?? null;
    }
    const name = catalogAgency?.name ?? entry?.agency?.name ?? entry?.area?.serviceName ?? entry?.slug;
    if (!entry || (!entry.public && !BETA)) {
      if (!name) throw await data.noAgencyMatching(query, await data.publicAgencies());
      const unmapped = catalogAgency && ON_DEMAND_NOT_MAPPED[catalogAgency.slug];
      return { agency: name, zones: [], note: unmapped ? `${ON_DEMAND_NOT_MAPPED_NOTE} Atlas has no outline or hours for it.` : `Atlas has no on-demand zones for ${name}.` };
    }
    const geometry = await geometryOf(r, entry);
    const timeZone = (catalogAgency as { timezone?: string } | null)?.timezone ?? (entry.agency?.timezone as string | undefined);
    const service = onDemandZonesInEffect({ ...(entry.area as Omit<OnDemandServiceDetails, 'features'>), features: geometry.features, stopFeatures: geometry.stopFeatures }, localDateIn(timeZone)) as Omit<OnDemandServiceDetails, 'stopFeatures'> & { features: GeoJSON.Feature[]; stopFeatures?: GeoJSON.Feature[]; sourceUrl?: string };
    const zones = service.features as GeoJSON.Feature[];
    const base = { agency: name, ...(entry.public ? {} : { beta: BETA_SERVICE_ROLLOUT_NOTICE }), riderRulesNote: MCP_ANSWER_NOTES.onDemandNoRiderRules, mappedOnlyNote: MCP_ANSWER_NOTES.onDemandMappedOnly, source: SOURCE };  // #2307 (CIV-1784): no link to the agency's page, which is where riders book
    // #2240 (CIV-4378): a service with no zone outline is either drawn as its stops alone (Ride CK), answered with the
    // map card's service wording and stop count, or not on the map at all, which says so in the map's own words.
    if (!zones.length) {
      if (!service.stopFeatures?.length) return { ...base, zones: [], note: ON_DEMAND_NOT_MAPPED_NOTE };
      // #1400 (CIV-4499): Ride CK's 257 stops each belong to an area (Chatham, Wallaceburg), so the service as a whole counted
      // none of them in pickup. Each area with stops is its own entry, as the map's zone card counts them; stops in no area
      // stay with the service.
      const stopAreas = new Set(service.stopFeatures.flatMap(f => onDemandStopZoneNames(service, f.properties)));
      const withStops = Object.keys(service.zoneMetadata ?? {}).filter(n => stopAreas.has(n));
      // A place that names one of the areas (Ride CK, "Wallaceburg") gets that area alone.
      const asked = place != null ? String(place).trim().toLowerCase() : '';
      const named = asked ? withStops.filter(n => n.toLowerCase() === asked) : [];
      // CIV-5488: any other place is placed like a zone answer's (the agency's stops, else the service's own by name), and
      // only the areas with a stop near it are listed: "Yonge and Bloor, Toronto" isn't covered by Ride CK.
      let areas = named.length ? named : withStops, nearStops = service.stopFeatures, unplaced: string | undefined, seeds: Array<{ name: string; lat: number; lon: number }> = [];
      if (asked && !named.length) {
        const placeable = !!catalogAgency && (await data.availableAgencies()).some(a => a.slug === catalogAgency.slug);
        if (placeable) ({ seeds } = await data.placeStops(catalogAgency!, String(place)));
        const own = () => service.stopFeatures!.filter(f => data.hasWordsAt(String((f.properties as { stopName?: unknown } | null)?.stopName ?? ''), String(place))).map(pointOf);
        const spots = seeds.length ? seeds : own();
        const within = metres != null ? Number(metres) : NEARBY_SEARCH_METERS;
        if (spots.length) {
          nearStops = nearStops.filter(f => spots.some(p => metresBetween(p, pointOf(f)) <= within));
          if (!nearStops.length) return { ...base, place, ...(seeds.length ? matchedStopsOf(seeds) : {}), zones: [], note: MCP_ANSWER_NOTES.noZoneNear(name, within), ...otherZones(withStops) };
          const reached = new Set(nearStops.flatMap(f => onDemandStopZoneNames(service, f.properties)));
          areas = withStops.filter(n => reached.has(n));
        } else unplaced = placeable ? MCP_ANSWER_NOTES.noPlaceZones : MCP_ANSWER_NOTES.cantPlace(place, name);
      }
      const loose = !named.length && nearStops.some(f => onDemandStopZoneNames(service, f.properties).length === 0);
      const list = [...areas.map(n => zoneText(service, n)), ...(loose || !areas.length ? [zoneText(service, undefined)] : [])];
      const others = withStops.filter(n => !areas.includes(n));
      return { ...base, ...(asked ? { place } : {}), ...(seeds.length ? matchedStopsOf(seeds) : {}), ...groupedZones(list), note: [MCP_ANSWER_NOTES.noZoneOutline, ...(unplaced ? [unplaced, MCP_ANSWER_NOTES.zonesNotAtPlace(name, place)] : [])].join(' '), ...otherZones(others) };
    }
    const areaName = (f: GeoJSON.Feature) => (f.properties as { areaName?: string } | null)?.areaName;
    // A zone drawn in several pieces is listed once.
    const once = <T extends { f: GeoJSON.Feature }>(list: T[]) => list.filter((x, i) => list.findIndex(y => areaName(y.f) === areaName(x.f)) === i);
    const all = () => groupedZones(once(zones.map(f => ({ f }))).map(({ f }) => zoneText(service, areaName(f))));
    if (place == null || String(place).trim() === '') return { ...base, ...all() };
    // #2327 (CIV-4550): a zone named for the place counts as the place too, so the zones beside it are found from either
    // name ("Glenridding Ravine" found Keswick, but "Keswick" missed Glenridding Ravine, whose stops are farther off).
    const named = zones.filter(f => { const n = areaName(f); return n != null && data.hasWordsAt(n, String(place)); });
    // CIV-4539 (OD1): when the place can't be placed by stops, every zone is listed with the one named for the place first,
    // and a note asks for the others too (West Glanbrook was listed third and the answer gave it alone).
    const allFor = (fallback: string) => {
      // CIV-5488: a place that matched nothing gets every zone, said to be every zone and not the place's.
      if (!named.length) return { ...all(), note: [fallback, MCP_ANSWER_NOTES.zonesNotAtPlace(name, place)].join(' ') };
      const first = zones.filter(f => named.includes(f)), rest = zones.filter(f => !named.includes(f));
      return { ...groupedZones(once([...first, ...rest].map(f => ({ f }))).map(({ f }) => zoneText(service, areaName(f)))), note: MCP_ANSWER_NOTES.namedZoneFirst(fallback, place) };
    };

    const within = metres != null ? Number(metres) : NEARBY_SEARCH_METERS;
    if (!catalogAgency || !(await data.availableAgencies()).some(a => a.slug === catalogAgency.slug)) {
      return { ...base, place, ...allFor(MCP_ANSWER_NOTES.cantPlace(place, name)) };
    }
    const { seeds, corner } = await data.placeStops(catalogAgency, String(place));
    if (!seeds.length) return { ...base, place, ...allFor(MCP_ANSWER_NOTES.noPlaceZones) };
    const near = zones.map(f => {
      const fromStops = Math.min(...seeds.map(s => metresFrom({ lat: s.lat, lon: s.lon }, f.geometry) ?? Infinity));
      const d = named.includes(f) ? 0 : Math.min(fromStops, ...named.map(z => metresBetweenZones(z.geometry, f.geometry)));
      return { f, d };
    }).filter(x => x.d <= within).sort((a, b) => a.d - b.d);
    const nearOnce = once(near);
    const nearCut = cutList(nearOnce, ON_DEMAND_ZONES_MAX, x => x.d);
    const shown = new Set(nearCut.rows.map(({ f }) => areaName(f)));
    const others = nearOnce.length ? [...new Set(zones.map(areaName))].filter(n => !shown.has(n)) : [];
    const nearShared = sharedZoneNotes(nearOnce.map(({ f }) => zoneText(service, areaName(f))));
    return {
      ...base, place, ...matchedStopsOf(seeds), ...(corner ? { matchedAs: `No stop is named for both streets; these are the closest stops on each, ${corner.apart} m apart.` } : {}), within,
      ...(nearCut.truncated ? { more: `${nearCut.leftOut} more zones within ${within} m not listed here; ask with a smaller distance.` } : {}),
      ...zonesEnding(nearCut.rows.map(({ f }) => zoneText(service, areaName(f)))),
      ...nearShared,
      zones: withoutSharedNotes(nearCut.rows.map(({ f, d }) => ({ ...zoneText(service, areaName(f)), covers: d === 0, ...(d > 0 ? { metresAway: Math.round(d) } : {}) })), nearShared),
      ...(near.length ? {} : { note: MCP_ANSWER_NOTES.noZoneNear(name, within) }),
      ...otherZones(others),
    };
  },
};

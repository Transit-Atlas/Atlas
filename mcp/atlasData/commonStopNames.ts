/**
 * CIV-7436: the names people use for a stop that differ from the timetable's by a word. Read only where the name as typed
 * matches no stop, and each rule needs the rest of the name to match whole, so a place that is no stop's name (Pike Place)
 * still finds none. No single stop is listed here by hand.
 */
import { metresBetween } from '../../shared/geoDistance';
import { STATION_STOPS_MAX_APART_M } from '../../shared/rules/limits';
import { placeParts, stopMatchText } from '../../shared/stopNameText';
import { placesNamed, type Place } from '../places';

interface Placed { name: string; lat: number; lon: number }

/** Stops grouped into sites: each stop within STATION_STOPS_MAX_APART_M of another in its group (oneStationName's distance). */
export function stopSites<S extends { lat: number; lon: number }>(stops: readonly S[]): S[][] {
  const groups: S[][] = [];
  for (const s of stops) {
    const near = groups.filter(g => g.some(t => metresBetween({ lat: s.lat, lon: s.lon }, { lat: t.lat, lon: t.lon }) <= STATION_STOPS_MAX_APART_M));
    const merged = [s, ...near.flat()];
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups;
}

/** Kinds of street, which some agencies leave out of a corner's name (Winnipeg's "Eastbound Portage at Main"). */
const STREET_KINDS = new Set(['street', 'avenue', 'ave', 'av', 'road', 'rd', 'boulevard', 'blvd', 'drive', 'dr', 'lane', 'ln', 'parkway', 'pkwy', 'highway', 'hwy', 'crescent', 'cres', 'way', 'court', 'ct']);
/** Words people add to a station's name for the place around it ("Harvard Square", "Rideau Centre"). */
const PLACE_KINDS = new Set(['square', 'sq', 'centre', 'center', 'plaza', 'mall']);
/** Words left out of a place's initials ("University of ..."). */
const NOT_IN_INITIALS = new Set(['of', 'the', 'and', 'at', 'for']);

const oneSite = <S extends Placed>(stops: S[]): S[] => (stopSites(stops).length === 1 ? stops : []);

export function commonStopNames<S extends Placed>(stops: readonly S[], place: string): S[] {
  const parts = placeParts(place);
  const texts = stops.map(s => ({ s, text: stopMatchText(s.name) }));
  if (parts.length > 1) {
    // A corner typed with kinds of street the names leave out or shorten. A first "St" is a saint's name, never a street's.
    const bare = parts.map(p => p.split(' ').filter((w, i) => i === 0 || !STREET_KINDS.has(w)).join(' '));
    if (bare.every((p, i) => p === parts[i])) return [];
    return texts.filter(({ text }) => bare.every(p => ` ${text} `.includes(` ${p} `))).map(x => x.s);
  }
  const words = (parts[0] ?? '').split(' ').filter(Boolean), last = words[words.length - 1], rest = words.slice(0, -1).join(' ');
  if (rest && PLACE_KINDS.has(last)) {
    const station = oneSite(texts.filter(x => x.text === rest).map(x => x.s));
    if (station.length) return station;
  }
  // A streetcar loop the stops beside it are not named for: "Neville Park Loop" is at Neville Park Blvd.
  if (last === 'loop' && words.length > 2) return oneSite(texts.filter(({ text }) => ` ${text} `.includes(` ${rest} `)).map(x => x.s));
  // A stop named by its place's initials: "Dartmouth Hitchcock Medical Center" is "DHMC".
  const initials = words.filter(w => !NOT_IN_INITIALS.has(w)).map(w => w[0]).join('');
  return initials.length >= 3 ? oneSite(stops.filter(s => s.name.trim() === initials.toUpperCase())) : [];
}

/** A stop typed with its city, after a comma or as the last words ("Union Station, Toronto", "Union Station Toronto"), or null. */
export function cityAndStop(query: string): { stop: string; city: Place } | null {
  const comma = query.indexOf(',');
  if (comma > 0) {
    const [city] = placesNamed(query.slice(comma + 1).trim());
    return city ? { stop: query.slice(0, comma).trim(), city } : null;
  }
  const words = query.trim().split(/\s+/);
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const [city] = placesNamed(words.slice(-n).join(' '));
    if (city) return { stop: words.slice(0, -n).join(' '), city };
  }
  return null;
}

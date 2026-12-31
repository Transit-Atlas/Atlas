/**
 * CIV-7436: the names people use for a stop that differ from the timetable's by a word. Read only where the name as typed
 * matches no stop, and each rule needs the rest of the name to match whole, so a place that is no stop's name (Pike Place)
 * still finds none. No single stop is listed here by hand.
 */
import { metresBetween } from '../../shared/geoDistance';
import { STATION_STOPS_MAX_APART_M } from '../../shared/rules/limits';
import { placeParts, stopMatchText } from '../../shared/stopNameText';
import { isRegionName, placesNamed, type Place } from '../places';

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
/** One spelling for each kind, to tell "King Ave" from "King Rd". */
const KIND_SPELT: Record<string, string> = { avenue: 'ave', av: 'ave', road: 'rd', boulevard: 'blvd', drive: 'dr', lane: 'ln', parkway: 'pkwy', highway: 'hwy', crescent: 'cres', court: 'ct' };
const kindOf = (word: string | undefined) => (word && STREET_KINDS.has(word) ? KIND_SPELT[word] ?? word : null);
/** Whether a name holds a street, with the kind typed or none: "King Ave" is never "King Rd". */
function holdsStreet(text: string, bare: string, typed: string): boolean {
  const kind = kindOf(typed.split(' ').slice(1).find(w => STREET_KINDS.has(w)));
  return ` ${text} `.split(` ${bare} `).slice(1).some(after => { const named = kindOf(after.trim().split(' ')[0]); return !kind || !named || named === kind; });
}
/** Words people add to a station's name for the place around it ("Harvard Square", "Rideau Centre"). */
const PLACE_KINDS = new Set(['square', 'sq', 'centre', 'center', 'plaza', 'mall']);
/** Words left out of a place's initials ("University of ..."). */
const NOT_IN_INITIALS = new Set(['of', 'the', 'and', 'at', 'for']);

/** A last word that joins a stop's name to the words after it. */
const JOINS_NEXT = /^(and|at|of|&|@|\/|\+)$/i;

const oneSite = <S extends Placed>(stops: S[]): S[] => (stopSites(stops).length === 1 ? stops : []);

export function commonStopNames<S extends Placed>(stops: readonly S[], place: string): S[] {
  const parts = placeParts(place);
  const texts = stops.map(s => ({ s, text: stopMatchText(s.name) }));
  if (parts.length > 1) {
    // A corner typed with kinds of street the names leave out or shorten. A first "St" is a saint's name, never a street's.
    // A numbered street keeps its kind: without them, Calgary's "4 Ave & 5 St" found 5 Ave at 4 St, another corner.
    const bare = parts.map(p => /^\d/.test(p) ? p : p.split(' ').filter((w, i) => i === 0 || !STREET_KINDS.has(w)).join(' '));
    if (bare.every((p, i) => p === parts[i])) return [];
    return texts.filter(({ text }) => bare.every((p, i) => holdsStreet(text, p, parts[i]))).map(x => x.s);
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

/** A stop typed with its city, after a comma or as the last words ("Union Station, Toronto", "Union Station Toronto"), or null.
 * `split`: no comma says where the stop's name ends. `orRegion`: the city's words are a province's or state's name too, with or without "CA" (Canada or California). */
export function cityAndStop(query: string): { stop: string; city: Place; split: boolean; orRegion: boolean } | null {
  const orRegion = (words: string) => isRegionName(words.replace(/,?\s+ca$/i, ''));
  const comma = query.indexOf(',');
  if (comma > 0) {
    const words = query.slice(comma + 1).trim(), [city] = placesNamed(words);
    return city ? { stop: query.slice(0, comma).trim(), city, split: false, orRegion: orRegion(words) } : null;
  }
  const words = query.trim().split(/\s+/);
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const last = words.slice(-n).join(' '), [city] = placesNamed(last);
    // "Main and Lebanon" is a corner and "Bank of Montreal" a name: the city's words belong to them, not to a city.
    if (city) return JOINS_NEXT.test(words[words.length - n - 1]) ? null : { stop: words.slice(0, -n).join(' '), city, split: true, orRegion: orRegion(last) };
  }
  return null;
}

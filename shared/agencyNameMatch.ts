/**
 * CIV-4445: how a name someone types is read against an agency's names, for every MCP tool (findAgency) and find_route.
 * Case, accents, punctuation and word order don't matter ("Denver RTD" is "RTD (Denver)", "MTA NYCT Bus Manhattan" is
 * "MTA NYCT Bus (Manhattan)"), a few spelled-out names read as the short form an agency's feeds use, and a capitalised
 * state postal abbreviation reads as the state ("WA Ferries" is Washington State Ferries). A typed name
 * matches only when every word of it is one of the agency's words, so a looser match never picks an agency silently.
 */
import { MODE_DEFINITIONS, RAIL_LIKE_ROUTE_TYPES } from './rules/modes';

/** Spelled-out names and the word an agency's own names use instead, longest first (the logged misses, CIV-4433). */
export const AGENCY_NAME_PHRASES: ReadonlyArray<readonly [string, string]> = [
  ['new york city transit', 'nyct'],
  ['new york city', 'nyct'],
  ['nyc', 'nyct'],
  ['saint', 'st'],
  ['and', ''],
];

/** Words that say what an agency is, not which: never enough on their own to suggest one. */
const GENERIC_WORDS = new Set(['transit', 'transportation', 'transport', 'authority', 'regional', 'region', 'county', 'city', 'area',
  'district', 'system', 'bus', 'buses', 'service', 'services', 'metro', 'metropolitan', 'public', 'the', 'of', 'de', 'du', 'la', 'le', 'des',
  // CIV-4987 (#1542): a route's "Line" ("E Line") is no clue to which agency: it suggested Texarkana T-Line and Mountain Line.
  'line', 'lines']);

/** CIV-5875: an agency's alias written as an abbreviation (capitals, such as "STA" or "GOVA"), which the resolver reads as a short name. */
export const isAbbreviation = (alias: string): boolean => /^[A-Z][A-Z0-9&-]{1,7}$/.test(alias);

/** US state postal abbreviations people type in a name ("WA Ferries" is Washington State Ferries, CIV-5868). */
export const STATE_POSTAL: Readonly<Record<string, string>> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

/** A name as plain lowercase words: accents and punctuation dropped, the phrases above read as their short form. */
export function nameWords(text: string): string[] {
  // CIV-5868: a capitalised postal abbreviation reads as the state ("WA" is Washington, in a name typed or an agency's own).
  const spelled = text.replace(/[A-Za-z]+/g, w => (/^[A-Z]{2}$/.test(w) ? STATE_POSTAL[w] : undefined) ?? w);
  let s = ` ${spelled.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
  for (const [long, short] of AGENCY_NAME_PHRASES) s = s.split(` ${long} `).join(short ? ` ${short} ` : ' ');
  return s.trim().split(/\s+/).filter(Boolean);
}

/** #2297: the words of Atlas's mode labels ("bus", "light rail"), with plurals: a mode typed after an agency's name. */
const MODE_WORDS: ReadonlySet<string> = new Set([...MODE_DEFINITIONS.flatMap(m => nameWords(m.label)), 'train'].flatMap(w => [w, `${w}s`, `${w}es`]));
/** CIV-5279: "train" ("PATH train") is any rail mode; no mode label has the word. */
const TRAIN_LABELS: readonly string[] = MODE_DEFINITIONS.filter(m => RAIL_LIKE_ROUTE_TYPES.includes(m.id)).map(m => m.label);

/**
 * CIV-4523: the mode words typed that an agency's own names lack ("Rail" in "County Transit Rail"), each as the mode labels
 * it names ("rail" names Light rail and Commuter rail). Empty when the name typed names no mode beyond the agency's names.
 */
export function modesLeftOver(names: readonly string[], query: string): string[][] {
  const have = new Set(names.flatMap(nameWords));
  const single = (w: string) => [w, w.replace(/es$/, ''), w.replace(/s$/, '')];
  return nameWords(query).filter(w => MODE_WORDS.has(w) && !have.has(w))
    .map(w => /^trains?$/.test(w) ? [...TRAIN_LABELS] : MODE_DEFINITIONS.filter(m => nameWords(m.label).some(l => single(w).includes(l))).map(m => m.label as string));
}

/**
 * True when every word typed is one of the agency's words (its names, places and former names together). With
 * `modesOptional`, a mode word the agency's names lack may be left over ("NJ Transit Bus" is "NJ Transit", #2297), as long
 * as some other word matches.
 */
export function hasAllNameWords(names: readonly string[], query: string, modesOptional = false): boolean {
  const q = nameWords(query);
  if (!q.length) return false;
  // CIV-4418: a name typed with its words split or joined differently is the same name ("Tri-County Link" is "TriCounty Link").
  const joined = q.join('');
  if (names.some(n => nameWords(n).join('') === joined)) return true;
  const have = new Set(names.flatMap(nameWords));
  if (!modesOptional) return q.every(w => have.has(w));
  // CIV-4418: "Region" or "Regional" typed in a name may be left over too ("Niagara Region Transit" is Niagara Transit).
  const optional = (w: string) => MODE_WORDS.has(w) || REGION_WORDS.has(w);
  return q.some(w => have.has(w) && !optional(w)) && q.every(w => have.has(w) || optional(w));
}

/** CIV-4418: words people add to an agency's name that its own names often lack. */
const REGION_WORDS: ReadonlySet<string> = new Set(['region', 'regional']);

/** Small words an agency's initials skip ("Société de transport de Montréal" is STM). */
const INITIALS_SKIP: ReadonlySet<string> = new Set(['of', 'the', 'and', 'de', 'du', 'des', 'la', 'le', 'd', 'l']);

/**
 * CIV-4418: a name as its initials, lowercase: each word's first letter, a word typed in capitals kept whole ("Greater
 * Cleveland RTA" is gcrta) and a bracketed place dropped. One word is itself ("KCM" is kcm). Empty under 3 letters.
 */
export function initialsOf(text: string): string {
  const words = text.replace(/\s*\([^()]*\)\s*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const out = words.length === 1 ? words[0].toLowerCase()
    : words.filter(w => !INITIALS_SKIP.has(w.toLowerCase())).map(w => (/^[A-Z]{2,}$/.test(w) ? w : w[0]).toLowerCase()).join('');
  return out.length >= 3 ? out : '';
}

/**
 * CIV-4418: true when one side is initials and the other is spelled out from them, either way round, using the agency's
 * own names (never its places): "KCM" is King County Metro, "Greater Cleveland Regional Transit Authority" is GCRTA
 * (Cleveland). Two spelled-out names with the same initials never match ("City of Lone Tree" is not City of Longview Transit).
 */
export function hasSameInitials(names: readonly string[], query: string): boolean {
  const q = initialsOf(query);
  if (!q) return false;
  const typedAsInitials = nameWords(query).length === 1;
  return names.some(n => (typedAsInitials ? initialsOf(n) === q && nameWords(n).length > 1 : nameWords(n).includes(q)));
}

/**
 * The share of the typed words an agency has, counting only words that say which agency (0 when none of those match).
 * Ranks find_route's closest matches and the suggestions in "no agency matching".
 */
export function nameWordScore(names: readonly string[], query: string): number {
  const q = [...new Set(nameWords(query))];
  const have = new Set(names.flatMap(nameWords));
  const telling = q.filter(w => !GENERIC_WORDS.has(w));
  if (!telling.some(w => have.has(w) || [...have].some(h => nearWord(h, w)))) return 0;
  // CIV-5371: a word typed one slip off ("statoin") counts half, as a cut-short word does, so it never outranks the exact one.
  return q.filter(w => have.has(w)).length / q.length + telling.filter(w => [...have].some(h => nearWord(h, w))).length / (2 * q.length);
}

/** The fewest words a near word may have letters in: a slip in a short word ("bus", "line") makes another word. */
const NEAR_WORD_MIN_LETTERS = 5;

/**
 * Whether two different words are near: one starts the other (both over 3 letters), or (CIV-5371, "Dufferin Statoin")
 * both have NEAR_WORD_MIN_LETTERS or more and differ by one letter added, dropped, changed or two side by side swapped.
 */
function nearWord(h: string, w: string): boolean {
  if (h === w) return false;
  if (h.length > 3 && w.length > 3 && (h.startsWith(w) || w.startsWith(h))) return true;
  return h.length >= NEAR_WORD_MIN_LETTERS && w.length >= NEAR_WORD_MIN_LETTERS && oneSlipApart(h, w);
}

/** True when two words differ by exactly one letter added, dropped or changed, or one pair of neighbours swapped. */
function oneSlipApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** The few items closest to the name typed, best first, ties by shorter name; none that share no telling word. */
export function closestByName<T>(items: readonly T[], namesOf: (x: T) => readonly string[], labelOf: (x: T) => string, query: string, limit = 3): T[] {
  return items.map(x => ({ x, s: nameWordScore(namesOf(x), query) })).filter(e => e.s > 0)
    .sort((a, b) => b.s - a.s || labelOf(a.x).length - labelOf(b.x).length).slice(0, limit).map(e => e.x);
}

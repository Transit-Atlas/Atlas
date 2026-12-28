import { escapeRegExp } from './escapeRegExp.js';

/**
 * MiWay express routes encode direction + route name in trip_headsign, not a terminal.
 * e.g. "135 E Express Eglinton Exp", "101 W Express Dundas Exp"
 */
export function isMiwayExpressHeadsign(headsign: string): boolean {
  const h = headsign.trim();
  return /^\d+\s+(?:[NSEW]\s+)?Express\s+.+\s+Exp$/i.test(h);
}

/**
 * CIV-3786 / CIV-3797: a destination that is a code, not a place: no letters at all ("22", "*") or an underscore code
 * ("EU_2025", "stop_123"; CIV-5142: parts joined by a slash too, Ulster "Weekend_K/UPL_2025"). The card-text check flags
 * these; agencies with `headsignFromLastStop` read the last stop instead.
 */
export function isCodeDestination(name: string): boolean {
  const n = name.trim();
  return n !== '' && (!/\p{L}/u.test(n) || /^[\p{L}]*_[\w/]*\d/u.test(n));
}

/** CIV-5142 (Ryan, 2026-12-11, "1"): joins a row's two ends when its trips end at two places: "to Kingston Plaza / UCAT Golden Hill". */
export const TWO_ENDS_JOINER = ' / ';

const DIRECTION_WORD = String.raw`(?:North|South|East|West)[- ]?bound|(?:NB|EB|WB|N/B|S/B|E/B|W/B)|(?<!Downtown )SB`;
/** #1836: a direction code or word ending a headsign, bare, after a dash, or in brackets. Codes are capitals only. */
const DIRECTION_AT_END = new RegExp(String.raw`(?:\s*\(\s*(?:${DIRECTION_WORD})\s*\)|\s+(?:-\s+)?(?:${DIRECTION_WORD}))$`, 'i');
/** #1836: one starting a headsign ("Eastbound Antioch BART", Hudson Link "EB Tarrytown"). */
const DIRECTION_AT_START = new RegExp(String.raw`^(?:\(\s*)?(?:${DIRECTION_WORD})(?:\s*\))?\s+(?:-\s+)?`, 'i');
/** CIV-7795: a stop's name as a place a bus goes to: without the side of the street it is on ("Clair at Gosling westbound", "NB LEVA AV @ LANTERN ST"). */
export const withoutDirectionWord = (name: string): string => name.replace(DIRECTION_AT_END, '').replace(DIRECTION_AT_START, '').trim() || name.trim();

/** #2172: a direction and a colon starting a headsign, spaced or not (Foothill Transit "East:Silver Streak Montclair", "West: El Monte Station"). */
const DIRECTION_COLON_AT_START = new RegExp(String.raw`^(?:North|South|East|West|${DIRECTION_WORD})\s*:\s*(?=\S)`, 'i');

/**
 * CIV-4658 (Atlas-Internal#1498): a direction's label from its headsign, "To <headsign>", unless the headsign already reads as
 * a direction ("Eastbound to SCC", "EB Tarrytown", "East: Puente Hills Mall", "To Downtown"), which would give
 * "To Eastbound to SCC". The direction words are this file's own.
 */
export function towardHeadsignLabel(headsign: string): string {
  const h = headsign.trim();
  return DIRECTION_AT_START.test(h) || DIRECTION_COLON_AT_START.test(h) || /^(?:to|towards?)\s/i.test(h) || COMPASS_TO.test(h) ? h : `To ${h}`;
}

/** #1619: a headsign that already says where it goes ("East to Appleby GO", Burlington), which "To" would only double. */
const COMPASS_TO = /^(?:North|South|East|West)\s+(?:to|towards?)\s/i;

/**
 * #1619: a direction label as Live shows it. Labels stored before the fix above read "To East to Appleby GO"; the extra
 * "To" is dropped on display, so the card never says "to" twice.
 */
export function liveDirectionLabel(label: string): string {
  const m = /^To\s+(.*)$/i.exec(label.trim());
  return m && COMPASS_TO.test(m[1]) ? m[1] : label;
}

/**
 * Shared headsign cleaning for pipeline (GeoJSON properties) and frontend (route panel).
 * Keep all stripping rules here so build-time and render-time labels stay in sync.
 *
 * Agency-specific quirks are noted inline. General rules apply across all feeds.
 * If an agency needs a targeted override that can't be expressed as a general rule,
 * add it to index.json (excludeRouteShortNames, etc.) and document it in CLAUDE.md.
 */
export function cleanHeadsign(
  headsign: string,
  shortName: string | null = null,
  longName: string | null = null,
  /** #1836: the pipeline keeps direction codes in the headsign it stores and groups trips by, so two patterns that differ only by one never merge (Kenosha 6229 "Bullen Middle School" and "... (Northbound)"); the app drops them at render. */
  opts: { keepDirection?: boolean } = {},
): string {
  let h = headsign;

  if (isMiwayExpressHeadsign(h)) return '';

  // NJ Transit appends fare instructions to trip headsigns (e.g. "-Exact Fare").
  // This is not part of the destination and should not appear in route cards.
  h = h.replace(/\s*-\s*Exact Fare\s*$/i, '');

  // REM (Montreal): branch prefixes like "A3 - Anse-à-l'Orme"
  h = h.replace(/^A[0-9]+\s*-\s*/i, '');

  if (shortName) {
    const escaped = escapeRegExp(shortName);
    // Strip route short name repeated at the start of the headsign (common in many feeds). A numbered route may carry a
    // one- or two-letter variant ("54S Lawrence East Short Turn"); the prefix must end the word, so a destination that only
    // starts with the route's number or letter keeps it ("12th Street", "AMERICAN CENTER", "211", #1139).
    const variant = /\d$/.test(shortName) ? '(?!(?:st|nd|rd|th)\\b)[A-Za-z]{0,2}' : '';
    h = h.replace(new RegExp(`^${escaped}${variant}(?:\\s+|\\s*-\\s*|$)`), '');
    // Zero-padded numeric short names: DART route "005" writes its headsigns as "5 LOVE FIELD AIRPORT" (#1098).
    // The card title already drops the zeros (routeLabelParts), so match the unpadded number when it stands alone.
    const unpadded = /^0+\d+$/.test(shortName) ? shortName.replace(/^0+/, '') : '';
    if (unpadded) h = h.replace(new RegExp(`^${unpadded}(?:\\s+|\\s*-\\s*)(?=\\S)`), '');
    if (longName) {
      const escapedL = escapeRegExp(longName);
      // "1 Main St towards Downtown" → "Downtown"
      h = h.replace(new RegExp(`^${escaped}\\s+${escapedL}\\s+(?:towards|to)\\s+`, 'i'), '');
      h = h.replace(new RegExp(`^${escapedL}\\s+(?:towards|to)\\s+`, 'i'), '');
    }
    h = h.replace(new RegExp(`^${escaped}\\s+(?:towards|to)\\s+`, 'i'), '');
  }

  // Calgary Transit MAX routes repeat the service brand in every headsign
  // (e.g. "MAX GREEN CITY CENTRE"). The route long name starts with the same
  // two-word brand, so keep only the actual terminal.
  const maxBrand = longName?.match(/^(MAX\s+\w+)/i)?.[1];
  if (maxBrand) {
    const escapedBrand = escapeRegExp(maxBrand);
    h = h.replace(new RegExp(`^${escapedBrand}\\s+`, 'i'), '');
  }

  // MVTA 4FUN: "4FUN East to MOA/MSP", "4FUN West to Marschall Road TS"
  h = h.replace(/^4FUN\s+(?:East|West)\s+(?:Mystic Lake\s+to\s+)?/i, '');
  h = h.replace(/^4FUN\s+(?:East|West)\s+to\s+/i, '');

  // Generic branch/direction prefix: DRT "A - ", GO Transit "KI - ", TTC "East - ". Without a space at the dash only a
  // code in capitals or digits is a prefix (Madison "601-SYCAMORE", Metlink "WELL-Express"); a word in a hyphenated
  // place name stays: REM "Bois-Franc" read "Franc", and "Saint-Jérôme", "Kippa-Ring" lost their first word (CIV-1146).
  h = h.replace(/^(?:[A-Za-z0-9]{1,5}(?:\s+-\s*|-\s+)|[A-Z0-9]{1,5}-)/, '');

  // Strip orphaned leading dash after branch/route-name prefix removal
  // e.g. "Gold Line - 8th & K Only" → (after stripping "Gold Line ") → "- 8th & K Only"
  h = h.replace(/^-\s+/, '');

  // TTC subway: "Line 1 (Yonge-University) towards Vaughan" → "Vaughan"
  h = h.replace(/^Line\s+\d+\s*\([^)]+\)\s+towards\s+/i, '');

  // Strip motion-state prefixes that agencies use instead of destination names.
  // "towards/to" — ubiquitous. "arriving" — Mountain Metro (Colorado Springs) uses
  // "Arriving Downtown" / "Arriving Manitou Springs" as headsigns; prefixing "to"
  // would produce "to Arriving Downtown", so strip it here first.
  h = h.replace(/^(?:towards|to|arriving)\s+/i, '');

  // TTC express headsigns: "960b Steeles West Express Towards Finch Station Via Pioneer Village Station"
  // → "Finch via Pioneer Village"
  // Only strip "Express" when it immediately precedes "Towards/To" — preserves "All Day Express" etc.
  h = h.replace(/\bExpress\b\s+(?=(?:towards|to)\s)/gi, '');
  // CIV-5456: a whole word only, so "University Of Toronto At Mississauga Campus" (MiWay 126) never reads "At Mississauga Campus".
  const ttcMatch = h.match(/\b(?:Towards|To)\s+(.+?)(?:\s+Via\s+(.+))?$/i);
  if (ttcMatch) {
    const rawDest = ttcMatch[1].trim();
    let dest = rawDest.replace(/\s+Station\b/gi, '');
    // Route 68 Warden → "Warden Station" must not collapse to bare long name "Warden".
    if (longName && dest.toLowerCase() === longName.toLowerCase().trim() && /\s+Station\b/i.test(rawDest)) {
      dest = rawDest;
    }
    let via = ttcMatch[2] ? ttcMatch[2].trim().replace(/\s+Station\b/gi, '') : '';
    h = dest;
    if (via) h += ' via ' + via;
  }
  // TTC: trailing compass suffix "- Nb", "- Sb" etc.
  h = h.replace(/\s+-\s+[NSEW]b$/i, '');
  // #1836, #1845: a direction code or word at the start or end of a headsign is the direction, not the place: CapMetro
  // "38th Street SB", Calgary "78th Avenue N Station (SB)", RTC "Maryland Pkwy Southbound", StarMetro "AZALEA - EASTBOUND",
  // Tri Delta "Eastbound Antioch BART", Foothill "East: Puente Hills Mall" (#2172). The card already names the direction. A code inside the name stays ("Broadway SB
  // Past Cedar Lane"), and so does a headsign that is only a direction or a route number with one. Santa Barbara MTD's "Downtown SB" is the city.
  const withoutDirection = opts.keepDirection ? '' : h
    .replace(DIRECTION_AT_END, '')
    .replace(DIRECTION_AT_START, '')
    .replace(DIRECTION_COLON_AT_START, '')
    .trim();
  // Nothing left but a route number ("Rt 3 Southbound", StarMetro "5 - NORTHBOUND"): the direction is all the headsign says, so it stays.
  if (withoutDirection && !/^(?:(?:Rt|Route)\.?\s*)?\d+[A-Z]?$/i.test(withoutDirection)) h = withoutDirection;
  // Trailing stop number/comma junk common in US feeds
  h = h.replace(/,\s+\d+.*$/i, '');
  h = h.replace(/,/g, '');

  // A lone slash with a space after it but not before joins two names: DART "INWOOD/ LOVE FIELD STATION" (#1098).
  // Evenly spaced "TC / MLK JR STATION" and headsigns with several slashes (lists of streets) are left alone.
  if ((h.match(/\//g) ?? []).length === 1) h = h.replace(/(\S)\/\s+(?=\S)/, '$1/');

  // exo / STM Montreal buses: headsigns sometimes include "Destination" as a literal word. It goes with the spaces
  // around it, so "Ouest Destination Anse-à-l'Orme" reads "Ouest Anse-à-l'Orme", not with two spaces (CIV-1154).
  h = h.replace(/\s*\bDestination\b\s*/gi, ' ');

  // (CIV-1153) A REM-only lookup used to rename any headsign containing "orme", "brossard" or "montagnes" to a REM
  // station, for every agency ("Les Ormes", "Terminus Brossard"). REM's own headsigns come out whole without it since
  // CIV-1146, so it is gone.

  // Known same-destination headsign variants where the source feed itself is inconsistent,
  // found via route-report --live triage before a France candidate's real launch:
  //   Lyon (TCL) ZI8: "Parc des Lumieres" (no accent) carries no real stop_times (0 stops,
  //     null headway) -- an orphaned duplicate of the real "Parc des Lumières 1" pattern.
  //   Nice (Lignes d'Azur) 69: "Leï Feirriero" / "Lei Feirrièro" -- same Niçard terminus,
  //     inconsistent accent placement between trips.
  //   TBM (Bordeaux), le Mans (SETRAM), Izilo (Lorient), Qub (Quimper): source feeds publish
  //     both an ALL-CAPS/no-accent internal stop code and a properly-cased display name for
  //     the same destination on different trips of the same route+direction. Confirmed a group
  //     pattern (4 independent feeds), not a one-off -- canonical form is always the non-caps,
  //     accented variant. Two other flagged pairs were checked and are NOT duplicates (left
  //     alone): Orléans' "Quai C/D/E" are genuinely different platforms, and Saint-Nazaire's
  //     "Redon"/"Besné" are different real origin towns -- both just have low edit distance.
  const knownHeadsignAliases: Record<string, string> = {
    'SAINTE CATHERINE': 'Sainte Catherine',
    'DE GARONNE': 'de la Garonne',
    'GARE DE BEGLES': 'Gare de Bègles',
    'BOUSCAT HIPPODROME': 'LE BOUSCAT Hippodrome',
    'MERIGNAC LY. DAGUIN': 'MERIGNAC Lycée Daguin',
    'LORMONT BUTTINIERE': 'LORMONT Buttinière',
    'ST LOUIS BELLE RIVE': 'SAINT LOUIS Belle Rive',
    'VILLENAVE PYRENEES': 'VILLENAVE Pyrénées',
    'GRADIGNAN ST. ORNON': 'GRADIGNAN Stade Ornon',
    'BORDEAUX REPUBLIQUE': 'BORDEAUX République',
    'REPUBLIQUE': 'République',
    'Parc des Exposition': 'Parc des Expositions',
    'Ste Catherine': 'Sainte Catherine',
    'Z.A. Petit Guelen': 'Petit Guelen',
    'Parc des Lumieres': 'Parc des Lumières 1',
    'Leï Feirriero': 'Lei Feirrièro',
    'ST MEDARD GALAXIE': 'SAINT MEDARD Galaxie',
    'MERIGNAC AEROPORT': 'MERIGNAC Aéroport',
    'AEROPORT': 'Aéroport',
  };
  if (h in knownHeadsignAliases) h = knownHeadsignAliases[h];

  // #2092: a headsign that is the route's name plus "Route" or "Line" names no place: Orangeville "Orange Route" left
  // "Route" once the route name went ("to Route"), Lindsay and Imperial Valley "Blue Line" left "Line". Nothing is left,
  // so the row reads as a route whose headsign repeats its name. "Loop" says something and stays.
  if (/^(?:route|line)$/i.test(h.trim())) return '';
  // #2101: a headsign that is only the route's own name, in any case or after "Route"/"Line", names no place either:
  // Calgary 809 "ROUTE 809", MATBUS 5 "Route 5", Valley Express "SANTA PAULA A". A direction word with it was kept above.
  if (shortName?.trim()) {
    const own = escapeRegExp(shortName.trim());
    if (new RegExp(`^(?:(?:route|rt\\.?|line)\\s*)?${own}$`, 'i').test(h.trim())) return '';
  }

  return h.trim();
}

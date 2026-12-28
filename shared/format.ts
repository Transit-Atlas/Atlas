import { cleanHeadsign, withoutDirectionWord } from './cleanHeadsign';
import { getRouteLabel } from './routeDisplay';
import { routeDisplay, shouldHideNumericRouteShortName } from './routeDisplay';
import { directionBranchFallback, isRedundantWithRouteName } from './headsignDisplay';
import { headwayAbout, headwayAmount } from './headwayText';
import { countOf } from './overflowText';
import { feedPlaceName, nameCase } from './nameCase';
import { lastStopDestination } from './lastStopDestination';
import { stopMatchText } from './stopNameText';
import { LOOPS_BACK_HERE_ROW_LABEL } from './noticeCopy/routeLabels';
import { ROUTE_TYPE, VIRTUAL_LRT_MODE } from './rules/modes';
export { cleanHeadsign, getRouteLabel };
// Name casing lives in nameCase.ts (CIV-1001); these keep the older import path working.
export { nameCase, ROUTE_NAME_ACRONYMS } from './nameCase';

/**
 * Single source of truth for "an active search should hide this sidebar overlay panel".
 * Every panel that floats over the same sidebar slot (route card, stop card, agency card,
 * live overview) must gate on this exact check — a one-off reimplementation is how these
 * panels have repeatedly ended up stacked/overlapping instead of yielding to search.
 */
export function searchOverlayHidesPanel(searchFocused: boolean, query: string): boolean {
  return searchFocused || query.trim() !== '';
}

/**
 * Compare pushes the sidebar's cards (route, stop, agency) down to this top so they clear the A map's
 * label and chips. The search suggestions and results are not cards: they hang straight under the
 * search bar, like outside Compare.
 */
export const COMPARE_PANEL_TOP = 160;
/** ...and to map A's own left corner, at the phone slot's inset (left-6), not beside the logo: on tablets the logo
 * offset put the card in the middle of the screen, against the divider (CIV-844). */
export const COMPARE_PANEL_LEFT = 24;

/** Top offset in px for the floating sidebar panel in Compare, or null to keep the normal slot under the search bar. */
export function comparePanelTop(compareActive: boolean, searchFocused: boolean, query: string): number | null {
  return compareActive && !searchOverlayHidesPanel(searchFocused, query) ? COMPARE_PANEL_TOP : null;
}


/**
 * Headway wording lives in headwayText.ts. This keeps the older name working:
 * fmtHeadway is "every N min" (or the bare "N min" with style 'compact').
 */
export function fmtHeadway(minutes: number | null | undefined, style: 'narrative' | 'compact' = 'narrative'): string {
  return style === 'compact' ? headwayAmount(minutes) : headwayAbout(minutes);
}


export function cleanRouteShortName(shortName: string | null | undefined): string {
  if (!shortName) return '';
  // Strip leading zeros for digits only (e.g. "01" -> "1", but leave "0" alone)
  if (shortName.length > 1 && shortName.startsWith('0') && /^\d+$/.test(shortName)) {
    return shortName.replace(/^0+/, '');
  }
  return shortName;
}

export function cleanRouteDisplayName(displayName: string, shortName: string): string {
  const cleanedShort = cleanRouteShortName(shortName);
  if (cleanedShort !== shortName) {
    let name = displayName;
    // Replace "Route 01" -> "Route 1"
    name = name.replace(new RegExp(`\\bRoute\\s+0+${cleanedShort}\\b`, 'i'), `Route ${cleanedShort}`);
    // Replace standalone occurrences of "01" -> "1"
    name = name.replace(new RegExp(`\\b0+${cleanedShort}\\b`, 'g'), cleanedShort);
    return name;
  }
  return displayName;
}

const UUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

/** Companion name for RouteListRow — omit when redundant with shortName (e.g. "Route 1" + "1"). */
export function routeListCompanionName(
  displayName: string | undefined | null,
  shortName: string
): string | undefined {
  if (!displayName) return undefined;
  const cleaned = cleanRouteShortName(shortName);
  if (displayName === cleaned) return undefined;
  const m = displayName.match(/^Route\s+(.+)$/i);
  if (m && cleanRouteShortName(m[1]) === cleaned) return undefined;
  return displayName;
}

export { shouldHideNumericRouteShortName };


/**
 * A route's label for any surface: `{ primary, secondary, text }` (see shared/routeDisplay.ts). Lists, search, Nearby and agency
 * pages show primary bold and secondary lighter; cards and one-line lists show `text` (both, joined by " — "). One text everywhere.
 */
export function routeLabels(input: Parameters<typeof routeDisplay>[0]) {
  const d = routeDisplay(input);
  // The route's own code in capitals ("SSSF", "RWXP", "CRSN") is never title-cased; it would read "Sssf".
  const ownCode = !!input.shortName && d.primary === input.shortName.trim() && /^[\p{Lu}\p{N}]+$/u.test(d.primary);
  const primary = ownCode ? d.primary : nameCase(d.primary, 'route');
  const secondary = d.secondary ? nameCase(d.secondary, 'route') : undefined;
  return { primary, secondary, text: secondary ? `${primary} — ${secondary}` : primary };
}

/**
 * A route's bold and lighter parts for a list row. Same cleaned names as the card title (see shared/routeDisplay.ts). Here,
 * not in the list component, so scripts can call it without loading the UI (#1995: the route label audit crashed on it).
 */
export function routeRowLabels(route: Parameters<typeof routeLabels>[0]) {
  const { primary, secondary } = routeLabels(route);
  return { shortName: primary, name: secondary };
}

/**
 * A route named by its number in a sentence or a small label (CIV-1569): "Route " + the number as `routeLabels` shows it
 * ("Route 504", "Route 52A", "Route 1" for "01", "Route SSSF"). Never build "Route " + a short name by hand, and never
 * parseInt a short name (it turns "52A" into "52"). Empty when there is no short name.
 */
export function routeShortLabel(shortName: string | null | undefined): string {
  const cleaned = cleanRouteShortName(shortName?.trim());
  if (!cleaned) return '';
  return withRouteWord(routeLabels({ shortName: cleaned, longName: null }).primary);
}

/** Several routes by number: "Route 504" for one, "Routes 501, 504" for more (each as `routeShortLabel` writes it). */
export function routesShortLabel(shortNames: readonly string[]): string {
  const names = shortNames.map(n => routeShortLabel(n).replace(/^Route /, '')).filter(Boolean);
  if (names.length === 0) return '';
  return names.length === 1 ? withRouteWord(names[0]) : `Routes ${names.join(', ')}`;
}

/** "Route " before a label already built by `routeLabels` (the map export's key: "Route 504 — King"). */
export function withRouteWord(label: string): string {
  return `Route ${label}`;
}

/** The word for a vehicle whose type isn't known: its fleet number then stands alone ("4508", not "Vehicle 4508"). */
export const GENERIC_VEHICLE = 'Vehicle';

/**
 * Vehicle word for a GTFS route_type (0 tram, 1 metro, 2 rail, 3 bus, 4 ferry, 12 monorail) or Atlas's LRT mode. A
 * streetcar route says "Vehicle": buses replace streetcars on it and the feed does not say which is which (CIV-926,
 * Ryan's pick). LRT and monorail are trains (CIV-1812).
 */
export function vehicleModeWord(routeType: number | null | undefined): string {
  switch (routeType) {
    case ROUTE_TYPE.TRAM: return GENERIC_VEHICLE;
    case ROUTE_TYPE.SUBWAY:
    case ROUTE_TYPE.RAIL:
    case ROUTE_TYPE.MONORAIL:
    case VIRTUAL_LRT_MODE: return 'Train';
    case ROUTE_TYPE.FERRY: return 'Ferry';
    default: return 'Bus';
  }
}

/** The count and its vehicle word, lower-case: "1 streetcar", "10 streetcars", "3 buses", "2 ferries". */
export function vehicleModeCount(count: number, modeWord: string): string {
  return countOf(count, modeWord.toLowerCase(), vehicleModePlural(modeWord).toLowerCase());
}

/** A route type's vehicle word, one and many ("Bus", "Buses"; "Train", "Trains"), for a sentence about that route's vehicles. */
export function vehicleModeWords(routeType: number | null | undefined): { one: string; many: string } {
  const one = vehicleModeWord(routeType);
  return { one, many: vehicleModePlural(one) };
}

/** A vehicle word's plural, as given: "Buses", "Trains", "Ferries". */
export function vehicleModePlural(modeWord: string): string {
  return /^bus$/i.test(modeWord) ? `${modeWord}es` : /^ferry$/i.test(modeWord) ? `${modeWord.slice(0, -1)}ies` : `${modeWord}s`;
}

/** Sidebar label for a live vehicle row when headsign is unavailable. */
export function liveVehicleRowLabel(
  v: { headsign: string | null; id: string; vehicleLabel?: string | null },
  index: number,
  modeWord: string = 'Bus'
): string {
  if (v.headsign) return v.headsign;
  const named = (n: string) => (modeWord === GENERIC_VEHICLE ? n : `${modeWord} ${n}`);
  const fleet = v.vehicleLabel?.trim();
  if (fleet && !UUID_LIKE.test(fleet)) return named(fleet);
  const id = v.id.trim();
  if (/^\d{3,7}$/.test(id)) return named(id);
  if (!UUID_LIKE.test(id)) {
    const tail = id.match(/\d{4,}$/)?.[0];
    if (tail) return named(tail);
  }
  return `Vehicle ${index + 1}`;
}


/** Destination label for route/stop cards — matches route card `to …` convention. Never "to to" (CIV-4002). */
export function withToPrefix(label: string): string {
  if (!label) return '';
  return /^to\s/i.test(label) || / to /i.test(label) ? label : `to ${label}`;
}

/** The headsign through the one cleanup (cleanHeadsign: a leading direction and colon, the route number and the like go). */
function cleanedBranchHeadsign(headsign: string | null | undefined, shortName: string, longName: string | null): string {
  if (!headsign?.trim()) return '';
  return /^A[0-9]/.test(shortName) ? headsign.trim() : cleanHeadsign(headsign.trim(), shortName, longName);
}

/**
 * A branch's destination as the cards name it, without their "to": the cleaned headsign in place-name casing, empty when
 * nothing is left. The cards (formatBranchLabel) and Atlas Studio's MCP answers (#2178) both name branches through this.
 */
export function branchPlaceName(headsign: string | null | undefined, shortName: string, longName: string | null): string {
  const raw = cleanedBranchHeadsign(headsign, shortName, longName);
  return raw ? feedPlaceName(raw) : '';
}

/** #2184: the headsign, once cleaned, only repeats the route's own name, so it names no destination (cards and Atlas Studio). */
export function branchRepeatsRouteName(headsign: string | null | undefined, shortName: string, longName: string | null): boolean {
  const raw = cleanedBranchHeadsign(headsign, shortName, longName);
  return !!raw && isRedundantWithRouteName(raw, shortName, longName ?? '');
}

/**
 * #2233: the headsign, once cleaned, names the stop being read (RFTA's BG at Rubey Park, "Rubey Park"): a loop that comes
 * back here, so it names no other destination for a rider at this stop.
 */
export function branchNamesStop(headsign: string | null | undefined, shortName: string, longName: string | null, stopName: string): boolean {
  const place = branchPlaceName(headsign, shortName, longName);
  return !!place && !!stopName.trim() && stopMatchText(place) === stopMatchText(stopName);
}

/** CIV-7795: a row's last stop as its destination, where its sign names no place: no bay and no side of the street (cards and Atlas Studio). */
export const endStopPlace = (stopName: string): string => feedPlaceName(withoutDirectionWord(lastStopDestination(stopName)));

/** CIV-7795: whether the headsign says where the row goes: something is left once it is cleaned, and it isn't the route's own name. */
export function branchNamesPlace(headsign: string | null | undefined, shortName: string, longName: string | null): boolean {
  return !!cleanedBranchHeadsign(headsign, shortName, longName) && !branchRepeatsRouteName(headsign, shortName, longName);
}

export function formatBranchLabel(
  headsign: string | null | undefined,
  shortName: string,
  longName: string,
  fallback = '',
): string {
  if (!branchNamesPlace(headsign, shortName, longName)) return withToPrefix(fallback);
  return withToPrefix(branchPlaceName(headsign, shortName, longName));
}

/** Unified branch label for route and stop cards. */
export function resolveBranchLabel(opts: {
  headsign: string | null | undefined;
  shortName: string;
  longName: string;
  directionId?: number;
  boundLabel?: string;
  multipleDirections?: boolean;
  /** When the card already shows NORTHBOUND/SOUTHBOUND etc., omit row labels that repeat it. */
  sectionBoundLabel?: string;
  /** CIV-4392 (#2233): the stop being read. A headsign naming this stop is a loop back here, not a destination. */
  stopName?: string;
  /** CIV-7795: the stop the row ends at, its name where the headsign names no place. */
  endStopName?: string;
  /** CIV-7795: that stop is the one being read, and the row is a loop. */
  loopsHere?: boolean;
}): string {
  if ((opts.loopsHere || opts.endStopName) && !branchNamesPlace(opts.headsign, opts.shortName, opts.longName)) {
    const place = opts.endStopName ? endStopPlace(opts.endStopName) : '';
    return opts.loopsHere || (opts.stopName && stopMatchText(place) === stopMatchText(opts.stopName)) ? LOOPS_BACK_HERE_ROW_LABEL : withToPrefix(place);
  }
  const hasSection = !!opts.sectionBoundLabel;
  const fallback = opts.multipleDirections && opts.directionId != null && !hasSection
    ? directionBranchFallback(opts.directionId, opts.boundLabel)
    : '';
  if (opts.stopName && branchNamesStop(opts.headsign, opts.shortName, opts.longName, opts.stopName)) {
    return withToPrefix(fallback) || LOOPS_BACK_HERE_ROW_LABEL;
  }
  let label = formatBranchLabel(opts.headsign, opts.shortName, opts.longName, fallback);
  if (hasSection && label) {
    const dest = label.replace(/^to\s+/i, '').trim().toLowerCase();
    if (dest === opts.sectionBoundLabel!.trim().toLowerCase()) label = '';
  }
  return label;
}

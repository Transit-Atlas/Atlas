import { BACK_PLACES } from '../backLinks';
import { FREQUENT_SERVICE_TITLE } from '../frequentService';
import { LIVE_MAP_TITLE } from '../liveWording';
import { OVERNIGHT_TITLE } from '../nightService';
import { PAGE_NAMES } from '../pageNames';

// ---- Map keys (CIV-957) ----
// K1 frequency-key heading
export const MAP_KEY_FREQUENCY = 'Frequency';
/**
 * CIV-4077 (Ryan, 2026-12-05: "maybe frequency in minutes actually but the words in minutes not bolded with no comma"): the unit
 * after the heading, in plain weight, so the steps under the bar are bare numbers. CIV-4686 (Ryan, 2026-12-08: "could it say
 * Frequency in mins w the colours beside it instead to make it a little shorter"; Editorial: Atlas writes "min", never "mins",
 * and "Frequency in min" doesn't read well, so the unit goes in brackets): "Frequency (min)", beside the colour bar.
 */
export const MAP_KEY_FREQUENCY_UNIT = '(min)';

/**
 * CIV-6107: the Live map's key heading. Its colours are Studio's Frequency view's colours (MAP_KEY_FREQUENCY,
 * liveGapColour): the same tiers, now reading how far apart the vehicles really are, so the heading adds "now",
 * as Studio's card rows say "apart now". Grey beside it is the not-measured line (NOT_MEASURED_LABEL).
 */
export const MAP_KEY_FREQUENCY_NOW = 'Frequency now';

/**
 * CIV-4269 (Ryan, 2026-12-11, picked 1: "Draw these lines faded, with no frequency colour"): the map key's step for the
 * faded line, drawn where a route card row reads a number with start/stop words but the map has no colour for it.
 * CIV-6336 (Ryan, 2026-12-16, of "Runs part of this period": "What is this"): plain words that don't need "period", short enough
 * for the key's pill on a phone.
 */
export const MAP_KEY_PART_PERIOD = 'Part of the time';

// K4 night-key (also the exported image's key)
export const MAP_KEY_NIGHT = OVERNIGHT_TITLE;

/** A Night service row whose overnight trips cover only part of the route (the list and the route card, CIV-1599). */
export const OVERNIGHT_PART_OF_ROUTE = 'Overnight service on part of the route';

/**
 * #1510, CIV-1609 (Ryan: "1"): a list row's or agency-page cell's start or end time read on only part of the route (a short
 * tail), as in "every 30 min until 1:51 PM on part of the route". The same words as OVERNIGHT_PART_OF_ROUTE.
 */
export const ON_PART_OF_ROUTE = 'on part of the route';

/** The title an exported map image carries, by view (sentence case, docs/style/VISUAL.md; CIV-1599). The export reads
 * the frequency view from MAP_EXPORT_TITLES.frequency, so the words and the check can't drift apart. */
export const MAP_EXPORT_TITLES = {
  frequency: 'Transit frequency',
  frequentService: FREQUENT_SERVICE_TITLE,
  night: MAP_KEY_NIGHT,
  bustang: 'Bustang connections',
  history: 'Service history',
  live: LIVE_MAP_TITLE,
} as const;

/** Shared labels used in more than one place (CIV-1599). */
export const ABOUT_ATLAS = BACK_PLACES.aboutAtlas;

export const VIEW_ON_MAP = 'View on map';

export const SEE_ALL_AGENCIES = 'See all agencies';

/** The link to the Docs page (About page, and the home page's static text, #1522). */
export const READ_HOW_ATLAS_WORKS = 'Read how Atlas works';

/** CIV-1733 (Ryan's exact text, 2026-11-16): what Atlas is, on About's "Built for looking closer." and the For Researchers intro. */
export const ATLAS_INTRO_TEXT = 'Atlas gathers published agency schedules in one place. Planners, researchers and advocates can compare routes across cities, time periods and modes, and see the patterns in scheduled service.';

/** CIV-5551 (the copy panel's settled pick): the For Researchers hero line. ATLAS_INTRO_TEXT, Ryan's exact text, stays on About's closing section. */
export const RESEARCHERS_INTRO_TEXT = 'Atlas reads scheduled frequency the same way for every agency. Researchers can set one city against another, or a weekday against a Sunday, on the same scale.';

export const WHATS_NEW_TITLE = PAGE_NAMES.whatsNew;

export const ON_DEMAND_SERVICE_LABEL = 'On-demand service';

export const ATLAS_BYLINE = 'Atlas by Civic Minds';

/** The Docs page's one name, on its links, heading and tab (Ryan, page-names refactor; CIV-1697 set it back to "Docs"). */
export const DOCS_PAGE_TITLE = PAGE_NAMES.docs;

export const EXPORT_MAP_TITLE = 'Export map image';

/** The locate button's name; Interval.tsx also finds the button by it, so both read this constant. */
export const LOCATE_ME_LABEL = 'Go to my location';

// ---- Neighbourhood shading (beta, CIV-482/CIV-524) ----
// Every text of the population density / median household income layer, approved word for word by Ryan
// (_review/civ-524). Class labels ("Under 50", "$50,000–$65,000") are built from the breaks in src/utils/contextLayer.ts.
// The settings row and its options.
export const CONTEXT_CONTROL_TITLE = 'Neighbourhood shading';

export const CONTEXT_OPTION_OFF = 'None';

export const CONTEXT_OPTION_DENSITY = 'Population density';

export const CONTEXT_OPTION_INCOME = 'Median household income';

// Legend titles, per metric (the unit is in the density title and in the income labels' $).
export const CONTEXT_LEGEND_TITLE_DENSITY = 'People per square kilometre';

export const CONTEXT_LEGEND_TITLE_INCOME = 'Typical household income';

// The grey hatched swatch.
export const CONTEXT_NO_DATA_LABEL = 'No reliable figure';

// The short credit after "OpenStreetMap · CARTO" while the shading is on, and its hover text with the survey years.
export const CONTEXT_CREDIT_SHORT = 'U.S. Census Bureau';

// CIV-2046: MBTA vehicle data is MassDOT's (Developers License Agreement). Ryan picked both places: the map pill while MBTA
// vehicles are on screen, and About's schedule sources.
export const MASSDOT_CREDIT_SHORT = 'MassDOT';

export const MASSDOT_CREDIT_URL = 'https://www.mass.gov/massdot-developers-data-sources';

export const MBTA_VEHICLES_CREDIT = `MBTA vehicle locations are provided by ${MASSDOT_CREDIT_SHORT}.`;

// CIV-461 (settled by the manager inside Ryan's approved change, 2026-11-21): an agency whose data licence requires credit
// but gives no sentence of its own. A licence's own sentence (dataLicense.credit) is used verbatim instead wherever it gives one.
export const scheduleDataCredit = (agencyName: string, licenceName?: string) =>
  `Schedules provided by ${agencyName}${licenceName ? ` under the ${licenceName}` : ''}.`;

export const contextCreditTitle = (years: readonly [number, number]) =>
  `Source: U.S. Census Bureau, American Community Survey 5-year estimates (${years[0]}–${years[1]}) and TIGER/Line boundaries`;

// The tap card's lines: "1,240 people per square kilometre", "$62,000 a year", "Could be off by about 18%".
export const contextDensityLine = (value: string) => `${value} people per square kilometre`;

export const contextIncomeLine = (value: string) => `${value} a year`;

export const contextMarginLine = (pct: string) => `Could be off by about ${pct}`;

// An area at the survey's top code (the highest figure it reports).
export const CONTEXT_INCOME_TOP = '$250,000 or more';

export const CONTEXT_NO_DENSITY = 'No population figure for this area.';

export const CONTEXT_NO_INCOME = 'No income figure for this area.';

export const contextUncertainLine = (pct: string) => `Too uncertain to show. It could be off by about ${pct}.`;

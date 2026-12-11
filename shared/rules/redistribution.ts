/**
 * #1693 (CIV-2121, CIV-4187): agencies whose data terms don't allow Atlas to serve their data to other tools. Whether an
 * agency is left out is its setting, not this file: config/agencies/<slug>.json says `"mcp": "nowhere"` (shared/agencyShows.ts
 * is the one reader), and every Atlas Studio MCP tool (local and hosted) and any data download Atlas adds reads that. This
 * file keeps only the reason for each one, shown on the Status page beside the "Removed" tag and in the MCP's answer; it
 * decides nothing. The map and History show their data inside Atlas and keep them. Why, with Ryan's words:
 * docs/product/decisions/2026-11.md, 2026-11-22.
 */
import { agencyShows, agencyShowsValue, agencySlugsWithValue, type ShowsWhere } from '../agencyShows.js';

export interface RedistributionExclusion { slug: string; reason: string }

/** Why each left-out agency is left out, by slug (a guard test checks it names exactly the agencies whose MCP setting is "nowhere"). */
export const REDISTRIBUTION_REASONS: Readonly<Record<string, string>> = {
  // WMATA's Transit Data Terms of Use bar "creating an application programming interface that enables access to Transit Data".
  'wmata': 'WMATA’s terms don’t allow an API that gives other tools access to its data.',
  // CIV-2124, group A: the terms don't allow sharing the data with other tools (_reports/civ-462/agencies-v2.tsv has each clause).
  'des-moines': 'DART’s data terms don’t allow sharing its data with other tools.',
  // NYC Ferry (#1898): its Developer Terms (ferry.nyc/developer-tools) only grant "revocable rights to use the provided
  // Developer Tools to test, design, and support your products and services", "Subject to the Terms and Conditions of
  // this Website" (ferry.nyc/legal). Those say, Item 3: "Any copying, redistribution, use or publication by you of any
  // such content or any part of the Site is prohibited"; Item 5: a licence "solely for your own personal use … not for
  // republication, distribution, assignment, sublicense, sale, preparation of derivative works, or other use."
  'nyc-ferry': 'NYC Ferry’s data terms don’t allow sharing its data with other tools.',
  'beeline': 'Westchester County’s Bee-Line data terms don’t allow sharing its data with other tools.',
  // CIV-2124, group C: the terms need the agency's consent; out until it gives it in writing.
  'norta': 'New Orleans RTA’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'cata-lansing': 'CATA’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'spokane': 'Spokane Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'trimet': 'TriMet’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'vre': 'VRE’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'rtcwashoe': 'RTC Washoe’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'mta-flint': 'Flint MTA’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'max-transit': 'MAX Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'citybus-lafayette': 'CityBus’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'cherriots': 'Cherriots’ data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  // CIV-3100: Embark, UTA and IndyGo use TriMet's terms template (site content usable only as displayed; any other use
  // needs the agency's express written consent), so the TriMet ruling of 2026-11-22 applies: out until it gives it in writing.
  'embark': 'Embark’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'uta': 'UTA’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'indygo': 'IndyGo’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  // CIV-2125, group C: the City of Whitehorse's open data terms limit use to internal and personal purposes without its written consent.
  'whitehorse': 'Whitehorse Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  // CIV-3245: Metro Bus's site terms (ridemetrobus.com/terms-of-use-privacy-policy, read 2026-11-28): "You also may not, without
  // Metro Bus's prior express written permission, "mirror" any material on any other server"; its content is for personal use only.
  // The TriMet ruling (2026-11-22) applies: on the map and in History, out of the MCP until it gives written permission.
  'stcloud': 'Metro Bus’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  // CIV-3500 (CIV-2957, Strategy 2026-11-30): "Does not fit" in the licence table (CIV-3014). The CIV-2124 rule applies:
  // on the map and in History, out of the MCP until written permission. The six 511NY feeds come under NYSDOT's 511NY
  // developer agreement, which needs an approved request; Broward, Sun Tran and Flint Hills need the agency's agreement.
  'part': 'PART’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'tor': 'Transport of Rockland’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'dutchess': 'Dutchess County Public Transit’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'hudsonlink': 'Hudson Link’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'jfk-airtrain': 'JFK AirTrain’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'chemung-county': 'Chemung County C-TRAN’s data comes through 511NY, whose terms don’t allow sharing it with other tools without NYSDOT’s approval, so it’s left out until written permission is given.',
  'broward-transit': 'Broward County Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'sun-tran': 'Sun Tran’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'flint-hills': 'Flint Hills ATA’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  // CIV-4687 (Strategy, 2026-12-10, rules-licence rule 3): the site terms bar distributing the data without the agency's
  // consent; on the map and in History, out of the MCP until it gives written permission.
  'quinte': 'Quinte Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'rtcsnv': 'RTC Southern Nevada’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
  'rochester-mn': 'Rochester Public Transit’s data terms don’t allow sharing its data with other tools without its consent, so it’s left out until the agency gives written permission.',
};

const GENERIC_REASON = 'Its data terms don’t allow sharing its data with other tools.';

/**
 * The slugs the MCP leaves out for their data terms, for counts: MCP setting "nowhere", or a terms agency opened on the Mac
 * only for a demo (CIV-4067: Spokane, "mac"), which the hosted MCP still refuses.
 */
export const redistributionExcludedSlugs = (): string[] => [
  ...agencySlugsWithValue('mcp', 'nowhere'),
  ...agencySlugsWithValue('mcp', 'mac').filter(slug => slug in REDISTRIBUTION_REASONS),
];

/**
 * The exclusion for an agency left out for its data terms where this process runs, or undefined. "nowhere" is out everywhere;
 * a terms agency set to "mac" (CIV-4067) is out wherever the MCP setting doesn't show it (the hosted server), with its reason,
 * and answered on the Mac. Any other "mac" or "preview" setting is not a terms exclusion.
 */
export const redistributionExclusion = (slug: string, where?: ShowsWhere): RedistributionExclusion | undefined => {
  const word = agencyShowsValue(slug, 'mcp');
  const termsHeld = word === 'nowhere' || (word === 'mac' && slug in REDISTRIBUTION_REASONS && !agencyShows(slug, 'mcp', where));
  return termsHeld ? { slug, reason: REDISTRIBUTION_REASONS[slug] ?? GENERIC_REASON } : undefined;
};

/** True when the MCP may answer for an agency where this process runs (the hosted server and the pipeline are "public", the local dev MCP "mac"). */
export const mayRedistribute = (slug: string, where?: ShowsWhere): boolean => agencyShows(slug, 'mcp', where);

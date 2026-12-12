/**
 * The focus list in one place (CIV-1866, from CIV-1865 and docs/product/STRATEGY.md "Focus cities and agencies"): the
 * places Live, History, Studio, the vehicles-needed figures and the MCP's pilot go deep in first. Imports only the
 * archive shard list (no app code), so the app, the scripts, the Worker and the tests all read it. Add an agency here,
 * not in a copy elsewhere; which agencies are recorded comes from the shards (CIV-1899).
 */

import { RECORDING_SLUGS } from '../liveAccess.js';

export interface FocusArea {
  slug: string;
  name: string;
  /** Agency data slugs (config/agencies/<slug>.json), in the order the strategy page lists them. */
  agencies: readonly string[];
}

export const FOCUS_AREAS: readonly FocusArea[] = [
  { slug: 'greater-golden-horseshoe', name: 'Greater Golden Horseshoe', agencies: ['ttc', 'hamilton', 'burlington', 'brampton', 'miway', 'drt', 'yrt', 'grt', 'go'] },
  { slug: 'kingston', name: 'Kingston', agencies: ['kingston'] },
  { slug: 'denver', name: 'Denver', agencies: ['rtd-denver'] },
  { slug: 'guelph', name: 'A small Ontario city (Guelph)', agencies: ['guelph'] },
  { slug: 'boston', name: 'Boston', agencies: ['mbta'] },
];

/**
 * Live only (CIV-3173, Ryan 2026-11-28, pick 1: "start recording Edmonton, Halifax and Muni now"): cities Live records so
 * every agency on its map has recordings and, in time, weekly figures. They are not focus areas for Studio, the
 * vehicles-needed figures or the pilot; only Live may hold them (this part of CIV-1866's rule is superseded).
 */
export const LIVE_ONLY_FOCUS_AREAS: readonly FocusArea[] = [
  { slug: 'edmonton', name: 'Edmonton (Live only)', agencies: ['edmonton'] },
  { slug: 'halifax', name: 'Halifax (Live only)', agencies: ['halifax'] },
  { slug: 'san-francisco', name: 'San Francisco (Live only)', agencies: ['sfmta'] },
];

/** Every focus agency, in the areas' order. */
export const FOCUS_AGENCY_SLUGS: readonly string[] = FOCUS_AREAS.flatMap(a => a.agencies);

const FOCUS_SET: ReadonlySet<string> = new Set(FOCUS_AGENCY_SLUGS);
export const isFocusAgency = (slug: string): boolean => FOCUS_SET.has(slug);
const LIVE_ONLY_SET: ReadonlySet<string> = new Set(LIVE_ONLY_FOCUS_AREAS.flatMap(a => a.agencies));
/** Live may hold a focus agency or a Live-only one (CIV-3173). */
export const isLiveFocusAgency = (slug: string): boolean => FOCUS_SET.has(slug) || LIVE_ONLY_SET.has(slug);

/** The agency Studio opens on when the address names none: the demo agency. */
export const STUDIO_DEFAULT_AGENCY = 'kingston';

/**
 * Studio's agencies, for its Schedules and vehicles-needed files: the four focus agencies plus TTC, YRT and the MBTA (Ryan,
 * 2026-11-21, option 1, CIV-2046). A product focus list, not a list of live agencies (the Live map's is LIVE_AGENCY_SLUGS).
 */
export const STUDIO_FOCUS_AGENCIES = ['kingston', 'hamilton', 'rtd-denver', 'guelph', 'ttc', 'yrt', 'mbta'] as const;

/**
 * Where each deeper product should go next (the strategy page's "Per product" table). A product may hold an agency only
 * from here, or when an agency or consultant asks for it; the main map and History have no such limit.
 */
export const PRODUCT_FOCUS = {
  /** Recorded now: the agencies in the archive shards marked `recording` (since CIV-2217, the cloud recorder's). */
  live: RECORDING_SLUGS,
  /** Agencies with a Schedules file. */
  studio: STUDIO_FOCUS_AGENCIES,
  /**
   * Agencies with a vehicles-needed file: the same seven (CIV-2046). Every route counts except intercity coach (Ryan,
   * 2026-11-21, CIV-2053): buses and streetcars as vehicles, subway and light rail in trains.
   */
  vehiclesNeeded: STUDIO_FOCUS_AGENCIES,
} as const satisfies Record<string, readonly string[]>;


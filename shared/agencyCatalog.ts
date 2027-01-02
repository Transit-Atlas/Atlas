import { isAgencyVisibleInBrowser, type BrowserAgencyVisibility } from './agencyVisibility.ts';
import { agencyShowsValueOf, type ShowsSetting } from './agencyShows.ts';
import { feedCreditFor, type FeedCreditKey } from './feedCredits.ts';
import type { AtlasMode } from './config';
import type { SupplementalFeedMeta, TemporaryWeekend } from './feedAvailability';
import type { HiddenAgencyReason } from './hiddenAgencyNote';
import type { CorrectionNotice } from './correctionNotices';
import type { OnDemandArea } from './onDemandAvailability';
import { agencyCount } from './agencyGroups.js';
import { mayHaveNewerFile } from './mayHaveNewerFile.ts';

/**
 * CIV-461: the agency's own data licence page, as read on `checkedOn`. `credit` is the page's own wording, verbatim,
 * and is set only where the page gives one. `unread` means the page could not be read; check it before relying on it.
 */
export interface AgencyDataLicense {
  url: string;
  attribution: 'required' | 'optional' | 'none' | 'unread';
  name?: string;
  credit?: string;
  /** The page's own words before the data's last-updated date, where it asks for one (STO: "Dernière mise à jour :"); the
   *  credit then ends with that label and the date Atlas last took the feed (lastRefreshedAt). */
  updatedLabel?: string;
  /** CIV-3483: the name the licence credits, where it isn't the agency (Metrolinx for GO and UP Express); the map's credit pill
   *  shows it once for every agency under that licence. */
  creditName?: string;
  /** CIV-3898: words inside `credit` the licence requires to be a link (CATA clause 6: "click here" to cata.org). */
  creditLink?: { text: string; href: string };
  /** CIV-3898: the licence requires the credit in bold (CATA clause 6: "legible bold print"). */
  creditBold?: boolean;
  checkedOn: string;
}

/** Fields the browser needs; pipeline feed URLs, source credentials and internal notes never ship here. */
export interface AgencyCatalogEntry extends BrowserAgencyVisibility {
  slug: string;
  name: string;
  center: [number, number];
  url?: string;
  stopsUrl?: string;
  corridorsUrl?: string;
  bbox?: [number, number, number, number];
  displayArea?: string;
  /** CIV-1277: its parent agency (config/parent-agencies.json), one row in the map's agency picker. */
  parentAgency?: string;
  /** CIV-7517: routes its file shares with another agency (number -> the agency that usually shows it), so an old link opens there (CIV-7897). */
  shownUnder?: Record<string, string>;
  lastFeedExpiry?: string | null;
  /** CIV-3115: the feed gives no real end date (lastFeedExpiry is then only the placeholder cap). */
  noFeedEnd?: boolean;
  /** CIV-7339: its file leaves the time blank at some stops and Atlas doesn't fill it in; only Atlas Studio reads it. */
  blankStopTimes?: true;
  /** CIV-5548: the no end date is a feed_info end rolling ahead of a blanket-year calendar (its own wording). */
  noFeedEndRolling?: boolean;
  /** CIV-3115: when the agency's timetable last changed (YYYYMMDD). */
  timetableChangedAt?: string | null;
  /** CIV-1011: the date most routes stopped being listed with nothing replacing them (YYYYMMDD); the agency shows Ryan's notice. Absent otherwise. */
  listingEndedOn?: string | null;
  /** CIV-6069: most of its usual weekday routes are on a temporary schedule this week, until `temporaryUntil` (YYYY-MM-DD); both or neither. */
  temporaryService?: boolean;
  temporaryUntil?: string;
  /** CIV-7694: the last day of a temporary Saturday or Sunday schedule, by the same rule; only Atlas Studio says it. */
  temporaryWeekend?: TemporaryWeekend;
  /** CIV-7943: our check has seen a newer schedule file than this one, or couldn't read the agency's (shared/mayHaveNewerFile.ts). Written only where it's true. */
  mayHaveNewerFile?: true;
  lastSupplementalFeeds?: SupplementalFeedMeta[];
  lastRefreshedAt?: string | null;
  lastFeedCheckAt?: string | null;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string | null;
  rolloutNotice?: string;
  pmtilesPending?: boolean;
  issueUrl?: string;
  issueUrls?: string[];
  overrideNote?: string;
  overrideNoteRoutes?: string[];
  /** CIV-1639: Atlas's own notes about fixes to this agency's data (shared/correctionNotices.ts), shown on the routes they name. */
  correctionNotices?: CorrectionNotice[];
  /** CIV-1060: why a hidden agency shows nothing; the card shows hiddenAgencyNoteFor(hiddenReason). */
  hiddenReason?: HiddenAgencyReason;
  feedReviewStatus?: 'review' | 'verified';
  feedQuality?: unknown;
  websiteUrl?: string;
  dataLicense?: AgencyDataLicense;
  /** #1692: a credit the feed's publisher requires (shared/feedCredits.ts), set from the feed URL at build time. */
  feedCredit?: FeedCreditKey;
  searchAliases?: string[];
  /** CIV-6268: the official full name behind an agency Atlas names by its letters (STM). Search reads it; nothing shows it. */
  fullNames?: string[];
  cities?: string[];
  timezone?: string | null;
  /** CIV-251: wins over the feed's agency_timezone (see shared/agencyTimezone.ts). */
  timezoneOverride?: string;
  manualFeedSource?: boolean;
  region?: string;
  officialName?: string;
  commonName?: string;
  nameQualifier?: string;
  /** Agency-published direction names keyed by route short name and GTFS direction_id. */
  directionLabels?: Record<string, Record<string, string>>;
  /** The agency's destination for a direction, keyed like directionLabels, where its trip headsign names the wrong end (RFTA HC). */
  directionHeadsigns?: Record<string, Record<string, string>>;
  /** Agency-level service represented by a boundary rather than route GeoJSON. */
  onDemandOnly?: boolean;
  onDemandServiceArea?: OnDemandArea;
}

/**
 * CIV-6129: the registry fields the catalog carries: the ones the app, the MCP and the agency page build read from it. Every
 * map visit downloads this file, so the pipeline's own settings and refresh records stay in the registry. Tied to
 * AgencyCatalogEntry: a field added there must be listed here, or the build fails. `shows` is written below in its older words.
 */
const CATALOG_FIELDS: Record<Exclude<keyof AgencyCatalogEntry, 'shows' | 'feedCredit' | 'mayHaveNewerFile'>, true> = {
  slug: true, name: true, center: true, url: true, stopsUrl: true, corridorsUrl: true, bbox: true, displayArea: true, parentAgency: true, shownUnder: true,
  region: true, cities: true, officialName: true, commonName: true, nameQualifier: true, searchAliases: true, fullNames: true, websiteUrl: true,
  lastFeedExpiry: true, noFeedEnd: true, noFeedEndRolling: true, timetableChangedAt: true, listingEndedOn: true, blankStopTimes: true,
  temporaryService: true, temporaryUntil: true, temporaryWeekend: true,
  lastSupplementalFeeds: true, lastRefreshedAt: true, lastFeedCheckAt: true, expiredFeedCheckCount: true, expiredFeedCheckSince: true,
  rolloutNotice: true, pmtilesPending: true, issueUrl: true, issueUrls: true, overrideNote: true, overrideNoteRoutes: true,
  correctionNotices: true, hiddenReason: true, staged: true, feedReviewStatus: true, feedQuality: true, dataLicense: true,
  timezone: true, timezoneOverride: true, manualFeedSource: true, directionLabels: true, directionHeadsigns: true,
  onDemandOnly: true, onDemandServiceArea: true,
};

export interface AgencyCatalogFile {
  mode: AtlasMode;
  agencyCount: number;
  agencies: AgencyCatalogEntry[];
}

/** Build the browser catalog from the full pipeline registry: only CATALOG_FIELDS, so nothing internal ships by default. */
export function buildAgencyCatalog(
  source: Array<Record<string, unknown>>,
  mode: AtlasMode,
): AgencyCatalogFile {
  const agencies = source
    .filter(agency => isAgencyVisibleInBrowser(agency, { mode }))
    .map(entry => {
      const { shows } = entry;
      const agency = Object.fromEntries(Object.entries(entry).filter(([field]) => field in CATALOG_FIELDS));
      const feedCredit = feedCreditFor(entry.feedUrl as Parameters<typeof feedCreditFor>[0]);
      // The published files keep saying hidden / beta-only in their old words (derived from the setting), for a browser still
      // running an earlier build; this is the one place that writes them (CIV-4187).
      const word = agencyShowsValueOf({ slug: String(entry.slug), shows: shows as ShowsSetting | undefined }, 'map');
      const legacy = word === 'public' ? {} : { hiddenInProduction: true, ...(word === 'preview' ? { betaOnly: true } : {}) };
      return { ...agency, ...legacy, ...(feedCredit ? { feedCredit } : {}), ...(mayHaveNewerFile(entry) ? { mayHaveNewerFile: true } : {}) } as unknown as AgencyCatalogEntry;
    });

  // CIV-5843: a parent agency's feeds are one agency, counted with the shared agencyCount, never the feed count.
  return { mode, agencyCount: agencyCount(agencies), agencies };
}

import { isAgencyVisibleInBrowser, type BrowserAgencyVisibility } from './agencyVisibility.ts';
import { agencyShowsValueOf, type ShowsSetting } from './agencyShows.ts';
import { feedCreditFor, type FeedCreditKey } from './feedCredits.ts';
import type { AtlasMode } from './config';
import type { SupplementalFeedMeta } from './feedAvailability';
import type { HiddenAgencyReason } from './hiddenAgencyNote';
import type { CorrectionNotice } from './correctionNotices';
import { agencyCount } from './agencyGroups.js';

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
  lastFeedExpiry?: string | null;
  /** CIV-3115: the feed gives no real end date (lastFeedExpiry is then only the placeholder cap). */
  noFeedEnd?: boolean;
  /** CIV-5548: the no end date is a feed_info end rolling ahead of a blanket-year calendar (its own wording). */
  noFeedEndRolling?: boolean;
  /** CIV-3115: when the agency's timetable last changed (YYYYMMDD). */
  timetableChangedAt?: string | null;
  /** CIV-1011: the date most routes stopped being listed with nothing replacing them (YYYYMMDD); the agency shows Ryan's notice. Absent otherwise. */
  listingEndedOn?: string | null;
  /** CIV-6069: most of its usual weekday routes are on a temporary schedule this week, until `temporaryUntil` (YYYY-MM-DD) where known. */
  temporaryService?: boolean;
  temporaryUntil?: string;
  lastSupplementalFeeds?: SupplementalFeedMeta[];
  lastRefreshedAt?: string | null;
  lastFeedCheckAt?: string | null;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string | null;
  expiredFeedCheckExpiry?: string | null;
  excludeRouteShortNames?: string[];
  rolloutNotice?: string;
  rolloutIssueUrl?: string;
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
  fare?: number;
  gtfsFares?: boolean;
  fareUrl?: string;
  websiteUrl?: string;
  dataLicense?: AgencyDataLicense;
  /** #1692: a credit the feed's publisher requires (shared/feedCredits.ts), set from the feed URL at build time. */
  feedCredit?: FeedCreditKey;
  searchAliases?: string[];
  cities?: string[];
  timezone?: string | null;
  /** CIV-251: wins over the feed's agency_timezone (see shared/agencyTimezone.ts). */
  timezoneOverride?: string;
  manualFeedSource?: boolean;
}

export interface AgencyCatalogFile {
  mode: AtlasMode;
  agencyCount: number;
  agencies: AgencyCatalogEntry[];
}

/**
 * Build the browser catalog from the full pipeline registry without leaking source fields.
 * `shortName` and `labelPlace` are read only by the agency page build, so it stays out of the catalog.
 * `internalNote` is engineering detail for maintainers (CIV-1060), never shown to users.
 * `exceptionNotes` (each fix setting's reason, issue and date, CIV-4176) is internal too.
 * `ntdId` / `ntdIdMissing` (the agency's National Transit Database id, or why it has none; CIV-5779) are for matching NTD files, internal too.
 */
export function buildAgencyCatalog(
  source: Array<Record<string, unknown>>,
  mode: AtlasMode,
): AgencyCatalogFile {
  const agencies = source
    .filter(agency => isAgencyVisibleInBrowser(agency, { mode }))
    .map(({ feedUrl, mdbFeedUrl: _mdbFeedUrl, historyMdbFeedIds: _historyMdbFeedIds, historyZipUrls: _historyZipUrls, supplementalFeedUrls: _supplementalFeedUrls, nextServiceDatesFeedUrls: _nextServiceDatesFeedUrls, nextServiceDatesSkipWeekendEvents: _nextServiceDatesSkipWeekendEvents, supplementalIdPrefixes: _supplementalIdPrefixes, formerSlugs: _formerSlugs, shortName: _shortName, labelPlace: _labelPlace, internalNote: _internalNote, exceptionNotes: _exceptionNotes, ntdId: _ntdId, ntdIdMissing: _ntdIdMissing, shows, ...agency }) => {
      const feedCredit = feedCreditFor(feedUrl);
      // The published files keep saying hidden / beta-only in their old words (derived from the setting), for a browser still
      // running an earlier build; this is the one place that writes them (CIV-4187).
      const word = agencyShowsValueOf({ slug: String(agency.slug), shows: shows as ShowsSetting | undefined }, 'map');
      const legacy = word === 'public' ? {} : { hiddenInProduction: true, ...(word === 'preview' ? { betaOnly: true } : {}) };
      return { ...agency, ...legacy, ...(feedCredit ? { feedCredit } : {}) } as unknown as AgencyCatalogEntry;
    });

  // CIV-5843: a parent agency's feeds are one agency, counted with the shared agencyCount, never the feed count.
  return { mode, agencyCount: agencyCount(agencies), agencies };
}

/** Shapes shared by the refresh modules (CIV-4131, split out of refresh.ts). */
import type { RecordedSameWeek } from '../releaseDiffChecks.js';
import '../loadEnv.js';
import type { AgencyProcessingOptions } from '../agencyFeeds.js';
import { type HiddenRouteRecord } from '../hiddenRoutes.js';
import { type FeedQuality } from '../../shared/feedQuality.js';
import type { FeedMetaFields } from '../refreshMeta.js';
import { type FeedCandidate } from '../feedSourceCandidates.js';
import { type CalendarSwitchWeeks, type NewPeriodSource, type SameSeasonSource } from '../releaseDiff.js';
import type { ShowsSetting } from '../../shared/agencyShows.js';

export interface RefreshAgencyResult {
  summary: string;
  processed?: boolean;
  stale?: boolean;
  refused?: boolean;
  /** #1251: every source was rejected (failed, empty or invalid); the run summary names these loudly. */
  noUsableSource?: string;
  /** CIV-8073: the download failed for `reason`, and the saved file the live map was made from was used. */
  savedCopy?: { reason: string; ended: boolean; expiry: string | null };
  hiddenRoutes?: HiddenRouteRecord[];
}

/** CIV-5210: the feed metadata fields are refreshMeta's FeedMetaFields, written once there. */
export interface AgencyEntry extends AgencyProcessingOptions, FeedMetaFields {
  slug: string;
  name: string;
  region?: string | null;
  center: [number, number];
  timezone?: string | null;
  timezoneOverride?: string;
  url: string;
  stopsUrl: string;
  corridorsUrl?: string;
  feedUrl: string | null;
  feedFallbackUrls?: string[];
  feedApiKeyEnvVar?: string;
  feedApiKeyParam?: string;
  mdbFeedUrl?: string | null;
  /** CIV-1485: the History sidecar keeps route_desc for routes with no long name (historyRefreshSidecar). */
  historyNameFromDesc?: boolean;
  /** CIV-7517: a route another agency's file holds too -> the agency it is normally shown under (pipeline/shownOnce.ts). */
  shownUnder?: Record<string, string>;
  /** CIV-5447: History keeps the routes excludeRouteShortNames leaves off the map (historyFeedConfig). */
  historyKeepsExcludedRoutes?: boolean;
  /** CIV-5448: single History figures the build leaves out (pipeline/historyHiddenFigures.ts). */
  historyHiddenFigures?: Array<{ route: string; period: string; day: 'rep' | 'sat' | 'sun'; part: string; reason: string; issue: string; date: string }>;
  /**
   * CIV-2335: the refresh on `refreshedAt` let a red headway-shift through because the output matched the
   * feed from the same date last year; publish-data-release accepts that flag while lastRefreshedAt matches.
   */
  sameSeasonMatch?: (SameSeasonSource & { refreshedAt: string }) | null;
  /** CIV-5219: the refresh on `refreshedAt` let a red headway-shift through as the agency's new schedule (a different period that had started); publish accepts it while lastRefreshedAt matches. */
  newPeriodMatch?: (NewPeriodSource & { refreshedAt: string }) | null;
  /** CIV-5547: the week change behind a headway-shift let through as the same file read for another week, for publish. */
  calendarSwitchMatch?: (CalendarSwitchWeeks & { refreshedAt: string }) | null;
  /** CIV-6242: the end (YYYYMMDD) of the ended timetable whose usual week replaced a holiday or break week; publish passes that end. */
  usualWeekAfterEnd?: string;
  /** CIV-4814: the live feed read on the new output's week, where that answered a day-count drop (refresh or rebuild) (releaseDiffChecks.acceptRecordedSameWeek). */
  sameWeekDrop?: RecordedSameWeek | null;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string | null;
  expiredFeedCheckExpiry?: string | null;
  agencyName?: string;
  /** CIV-4235: Live counts a trip as run only when its vehicle passed a timed stop (scripts/live/live-agency-config.ts). */
  liveDeliveredNeedsTimedStop?: boolean;
  /** CIV-5258: Live's timetable gives the map's stop IDs as stop_code (shared/liveStopIds.ts). */
  liveTimetableStopCodes?: boolean;
  /** CIV-6311: the first service date whose Live recordings count (shared/liveAgencyConfig.ts recordedFrom). */
  liveRecordedFrom?: string;
  staged?: boolean;
  shows?: ShowsSetting;
  issueUrl?: string;
  issueUrls?: string[];
  overrideNote?: string;
  overrideNoteRoutes?: string[];
  feedReviewStatus?: 'review' | 'verified';
  /** CIV-828: a hand-set feed_version whose file shows the "still being verified" notice; any other file retires it. */
  reviewFeedVersion?: string;
  lastFeedSourceKind?: FeedCandidate['kind'] | null;
  lastFeedSourceUrl?: string | null;
  feedQuality?: FeedQuality;
}

export type GeoJsonFc = { type: string; features: unknown[] };

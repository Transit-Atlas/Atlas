/** Shapes shared by the refresh modules (CIV-4131, split out of refresh.ts). */
import type { RecordedSameWeek } from '../releaseDiffChecks.js';
import '../loadEnv.js';
import type { AgencyProcessingOptions } from '../agencyFeeds.js';
import { type HiddenRouteRecord } from '../hiddenRoutes.js';
import { type FeedQuality } from '../../shared/feedQuality.js';
import { type SupplementalFeedMeta } from '../../shared/feedAvailability.js';
import { type FeedCandidate } from '../feedSourceCandidates.js';
import { type SameSeasonSource } from '../releaseDiff.js';
import type { ShowsSetting } from '../../shared/agencyShows.js';

export interface RefreshAgencyResult {
  summary: string;
  processed?: boolean;
  stale?: boolean;
  refused?: boolean;
  /** #1251: every source was rejected (failed, empty or invalid); the run summary names these loudly. */
  noUsableSource?: string;
  hiddenRoutes?: HiddenRouteRecord[];
}

export interface AgencyEntry extends AgencyProcessingOptions {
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
  lastSupplementalFeeds?: SupplementalFeedMeta[];
  lastFeedExpiry?: string | null;
  lastPeekedExpiry?: string | null;
  lastFeedStart?: string | null;
  lastFeedVersion?: string | null;
  /** Archive key of the zip the live artifacts came from; its hash decides "unchanged" (#1423). */
  lastRawArchiveKey?: string | null;
  /** The processed zip's content key (zipContentKey), compared before the byte hash (#1423). */
  lastFeedContentKey?: string | null;
  lastRefreshedAt?: string | null;
  lastFeedCheckAt?: string | null;
  /** A fetched timetable starting on this date waits until then (#1144). */
  heldFeedStart?: string | null;
  /** CIV-1223: the zips the release gate last refused, so the daily check doesn't start the same refresh again. */
  refusedFeedSha256?: string | null;
  /**
   * CIV-2335: the refresh on `refreshedAt` let a red headway-shift through because the output matched the
   * feed from the same date last year; publish-data-release accepts that flag while lastRefreshedAt matches.
   */
  sameSeasonMatch?: (SameSeasonSource & { refreshedAt: string }) | null;
  /** CIV-4814: the live feed read on the new output's week, where that answered a day-count drop (refresh or rebuild) (releaseDiffChecks.acceptRecordedSameWeek). */
  sameWeekDrop?: RecordedSameWeek | null;
  /** CIV-1011 stage 4: the picked week's key at the last refresh (serviceWeekKey). */
  lastServiceWeek?: string | null;
  /** When Atlas first obtained the current main feed file (YYYYMMDD). */
  feedObtainedAt?: string | null;
  /** CIV-3115: no real end date, the timetable's key and when it last changed (refreshMeta FeedMetaFields). */
  noFeedEnd?: boolean;
  noFeedEndFor?: string;
  lastTimetableKey?: string | null;
  timetableChangedAt?: string | null;
  expiredFeedCheckCount?: number;
  expiredFeedCheckSince?: string | null;
  expiredFeedCheckExpiry?: string | null;
  agencyName?: string;
  /** CIV-4235: Live counts a trip as run only when its vehicle passed a timed stop (scripts/live/live-agency-config.ts). */
  liveDeliveredNeedsTimedStop?: boolean;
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

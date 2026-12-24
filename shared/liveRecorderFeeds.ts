/**
 * CIV-2073: what the cloud recorder (atlas.live.v2) polls for each Live agency, read from the lists that already hold it:
 * the archive feeds (shared/liveArchiveFeeds.ts) where an agency is archived, else its Live polling config
 * (shared/livePollingConfig.ts). Its pace is shared/rules/live.ts's. No URL, filter or pace is typed here.
 */
import { DEFAULT_API_KEY_PARAM } from './rtFeed.js';
import { escapeRegExp } from './escapeRegExp.js';
import { LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_TRIP_FEEDS, LIVE_RECORDER_ONLY_FEEDS, type LiveRecorderFeedPair } from './liveArchiveFeeds.js';
import { LIVE_POLLING_ROUTES } from './livePollingConfig.js';
import { LIVE_MIN_DAYS_TO_SHOW, LIVE_POSITIONS_ONLY_SLUGS, LIVE_RECORDER_ALL_ROUTES, LIVE_RECORDER_ROUTE_IDS, livePaceSec } from './rules/live.js';

export interface LiveRecorderFeed {
  slug: string;
  positionsUrl: string;
  /** Null for a positions-only agency (LIVE_POSITIONS_ONLY_SLUGS) or one with no trip feed. */
  tripsUrl: string | null;
  /** Only vehicles whose route_id matches are kept. */
  routeFilterSource: string;
  paceSec: number;
  /** CIV-5313: more feed pairs for the same agency, read with the first and joined as one feed (GRT's ION). */
  extraFeeds?: readonly LiveRecorderFeedPair[];
  /** The key, by its Worker secret's name, and how the feed takes it. */
  apiKey?: { env: string; param?: string; header?: true };
}

const idsFilter = (ids: readonly string[]) => `^(${ids.map(escapeRegExp).join('|')})$`;
/** CIV-2939: every vehicle on a route (any route_id). */
const ALL_ROUTES_FILTER = '.+';

/**
 * CIV-5810: the good days a week needs before Live shows figures, when the cloud recorder records this agency; null when
 * it doesn't. The one check every "Live doesn't cover" line uses, so the Live report page and the Live map can't disagree.
 */
export function liveRecordingDays(slug: string): number | null {
  return liveRecorderFeed(slug) ? LIVE_MIN_DAYS_TO_SHOW : null;
}

export function liveRecorderFeed(slug: string): LiveRecorderFeed | null {
  const positionsOnly = LIVE_POSITIONS_ONLY_SLUGS.includes(slug);
  const archived = LIVE_ARCHIVE_POSITION_FEEDS.find(f => f.slug === slug);
  if (archived) {
    const trips = LIVE_ARCHIVE_TRIP_FEEDS.find(f => f.slug === slug);
    return {
      slug,
      positionsUrl: archived.url,
      tripsUrl: positionsOnly ? null : trips?.url ?? null,
      routeFilterSource: LIVE_RECORDER_ALL_ROUTES.includes(slug) ? ALL_ROUTES_FILTER : LIVE_RECORDER_ROUTE_IDS[slug] ? idsFilter(LIVE_RECORDER_ROUTE_IDS[slug]) : archived.routeFilterSource,
      paceSec: livePaceSec(slug),
      ...(archived.apiKeyHeader ? { apiKey: { env: archived.apiKeyHeader, header: true as const } } : {}),
    };
  }
  const only = LIVE_RECORDER_ONLY_FEEDS.find(f => f.slug === slug);
  if (only) return { ...only, tripsUrl: positionsOnly ? null : only.tripsUrl, paceSec: livePaceSec(slug) };
  const routes = LIVE_POLLING_ROUTES.filter(r => r.slug === slug);
  const cfg = routes[0];
  if (!cfg) return null;
  const ids = [...new Set(routes.flatMap(r => r.routeIds))];
  return {
    slug,
    positionsUrl: cfg.vehiclePositionsUrl,
    tripsUrl: positionsOnly ? null : cfg.tripUpdatesUrl,
    routeFilterSource: LIVE_RECORDER_ALL_ROUTES.includes(slug) ? ALL_ROUTES_FILTER : idsFilter(LIVE_RECORDER_ROUTE_IDS[slug] ?? ids),
    paceSec: livePaceSec(slug),
    ...(cfg.apiKeyParamEnvVar ? { apiKey: { env: cfg.apiKeyParamEnvVar, param: cfg.apiKeyParamName ?? DEFAULT_API_KEY_PARAM } }
      : cfg.apiKeyHeaderEnvVar ? { apiKey: { env: cfg.apiKeyHeaderEnvVar, header: true as const } } : {}),
  };
}

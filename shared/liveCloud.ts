/**
 * CIV-2894 (Ryan, 2026-11-24): where the Live page reads its vehicles: the cloud recorder (CIV-2073 v2 snapshots) through
 * the read-only atlas-live-read Worker (workers/atlas-live-read), so /apps/live needs nothing running on the Mac. One place
 * for the URL and the origins it answers.
 */
import { LIVE_READ_ORIGIN, liveReadPath } from './rules/paths.js';

/** The Worker's address (workers.dev). */
export const LIVE_CLOUD_ORIGIN = LIVE_READ_ORIGIN;

/** CIV-2939: the cloud reader's path for an agency's latest whole-network vehicle count (Fleet's "In service"). */
export const LIVE_NETWORK_COUNT_PATH = liveReadPath('network-count');
/** Its URL for an agency. */
export const liveCloudNetworkCountUrl = (slug: string) => `${LIVE_CLOUD_ORIGIN}${LIVE_NETWORK_COUNT_PATH}?agency=${encodeURIComponent(slug)}`;

/** CIV-3763: the path for an agency's whole-network counts through its last complete service day of today's day type (Fleet's chart). */
export const LIVE_NETWORK_BY_HOUR_PATH = liveReadPath('network-count-by-hour');
/** Its URL for an agency. */
export const liveCloudNetworkByHourUrl = (slug: string) => `${LIVE_CLOUD_ORIGIN}${LIVE_NETWORK_BY_HOUR_PATH}?agency=${encodeURIComponent(slug)}`;

/** The cloud reader's URL for an agency's vehicles. */
export const liveCloudVehiclesUrl = (slug: string) => `${LIVE_CLOUD_ORIGIN}${liveReadPath('vehicles')}?agency=${encodeURIComponent(slug)}`;

/** Atlas's own sites and any localhost port (the dev servers). */
const ALLOWED_ORIGIN = /^(https:\/\/([a-z0-9-]+\.)*transitatlas\.fyi|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

/** The origin to echo in Access-Control-Allow-Origin, or null for any other caller. */
export const liveVehiclesCorsOrigin = (origin: string | null): string | null => (origin && ALLOWED_ORIGIN.test(origin) ? origin : null);

/** The cloud reader's URLs for a route's Live files (CIV-2914), in place of the local API's /api/live-*. */
/** The Live analysis reads atlas-live-read serves besides vehicles (CIV-2914). */
/** 'speed' (CIV-4074): Studio's Speed files; the cloud reader never serves them (a 404), so only a dev build's local API answers. */
/** 'network' (CIV-6170): the lines, or one part of the day's figures, of an agency's whole network (shared/liveNetworkFile.ts). */
/** 'gaps-now' (CIV-5476): every route's gaps between vehicles now, for one agency. */
export type LiveCloudRead = 'segments' | 'dashboard' | 'recent' | 'agency' | 'gaps' | 'stop' | 'lateness' | 'speed' | 'gaps-now' | 'trips-today' | 'network';
export const liveCloudUrl = (what: LiveCloudRead, params: Record<string, string>) =>
  `${LIVE_CLOUD_ORIGIN}${liveReadPath(what)}?${new URLSearchParams(params).toString()}`;

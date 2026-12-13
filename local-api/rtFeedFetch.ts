/**
 * CIV-4000: local-api's one GTFS-realtime fetch and decode (live-vehicles and live-stop), with Atlas's User-Agent, the
 * shared time limit, key rule and decode options (shared/rtFeed.ts). Never throws: a failure says why.
 */
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { APEX_SITE_URL } from '../shared/rules/paths.js';
import { FEED_DECODE_OPTIONS, FEED_TIMEOUT_MS, withFeedKey, type FeedKeyOptions } from '../shared/rtFeed.js';

export const USER_AGENT = `atlas-local-live/1.0 (${APEX_SITE_URL})`;

export type FeedFailure = 'timeout' | 'http-error' | 'decode-error';
export type FeedResult =
  | { ok: true; data: any }
  | { ok: false; reason: FeedFailure; detail: string };

export async function fetchRtFeed(url: string, opts: FeedKeyOptions): Promise<FeedResult> {
  const req = withFeedKey(url, opts, { 'User-Agent': USER_AGENT });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  try {
    const response = await fetch(req.url, { headers: req.headers, signal: controller.signal });
    if (!response.ok) return { ok: false, reason: 'http-error', detail: `upstream returned HTTP ${response.status}` };
    try {
      const feed = GtfsRealtimeBindings.transit_realtime.FeedMessage.decode(new Uint8Array(await response.arrayBuffer()));
      return { ok: true, data: GtfsRealtimeBindings.transit_realtime.FeedMessage.toObject(feed, FEED_DECODE_OPTIONS) };
    } catch {
      return { ok: false, reason: 'decode-error', detail: 'upstream returned unreadable data' };
    }
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError';
    return { ok: false, reason: timedOut ? 'timeout' : 'http-error', detail: timedOut ? 'upstream timed out' : 'could not reach upstream' };
  } finally {
    clearTimeout(timeout);
  }
}

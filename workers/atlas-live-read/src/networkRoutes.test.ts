/**
 * CIV-4828: the network count and by-hour routes, pinned before their shared helpers were pulled out, so the refactor
 * changes nothing a caller sees: status, body, Cache-Control and the CORS origin, read from a fake recorder bucket.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { NETWORK_BY_HOUR_PATH, NETWORK_COUNT_PATH } from './index';
import { RECORDER_SLUGS } from '../../../shared/liveAccess';
import { liveAgencyCoverage } from '../../../shared/liveCore';
import { liveRecorderFeed } from '../../../shared/liveRecorderFeeds';
import { LIVE_AGENCY_TIMEZONES } from '../../../shared/livePollingConfig';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION, type LiveSnapshotV2 } from '../../../shared/liveContract';
import { SITE_URL } from '../../../shared/rules/paths';

const NOW_MS = Date.UTC(2026, 11, 9, 18, 0, 0);
const agency = RECORDER_SLUGS.find(s => liveAgencyCoverage(s).hasVehicles && liveRecorderFeed(s) && LIVE_AGENCY_TIMEZONES[s])!;
const network = { onTrip: 412, noTrip: 9, atGarage: 3 };

/** A recorder bucket holding one snapshot per slot key for `agency` (captured at the slot), or nothing at all. */
function bucket(empty = false): R2Bucket {
  return {
    get: async (key: string) => {
      const slot = Number(/\/(\d+)\.json$/.exec(key)?.[1]);
      if (empty || !key.includes(`/${agency}/`) || !Number.isFinite(slot)) return null;
      const snap = { schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency, capturedAt: slot, sourceTimestamp: slot, tripsTimestamp: slot, paceSec: 30, tripsOk: true, headways: {}, records: [], network } as unknown as LiveSnapshotV2;
      const bytes = new TextEncoder().encode(JSON.stringify(snap));
      return { arrayBuffer: async () => bytes.buffer } as unknown as R2ObjectBody;
    },
  } as unknown as R2Bucket;
}

const call = (path: string, slug: string, empty = false) =>
  worker.fetch(new Request(`https://live.example${path}?agency=${slug}`, { headers: { Origin: SITE_URL } }), { LIVE_ARCHIVE: bucket(empty), MCP_LIVE: bucket(true) } as never);

describe('atlas-live-read network routes (CIV-4828)', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW_MS); });
  afterEach(() => vi.useRealTimers());

  it('finds a recorded agency to test with', () => expect(agency).toBeTruthy());

  it('serves the latest network count, short-cached, with the site as CORS origin', async () => {
    const res = await call(NETWORK_COUNT_PATH, agency);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=30');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE_URL);
    const body = await res.json() as Record<string, unknown>;
    expect(body).toMatchObject({ agency, vehicles: 412, noTrip: 9, atGarage: 3 });
    expect(body.ageSec).toBeGreaterThanOrEqual(0);
  });

  it('answers 404 for no recent count (cached) and for an agency it does not record (not cached)', async () => {
    const none = await call(NETWORK_COUNT_PATH, agency, true);
    expect(none.status).toBe(404);
    expect(await none.json()).toEqual({ error: 'The recorder has no recent count for this agency.' });
    expect(none.headers.get('Cache-Control')).toBe('public, max-age=0, s-maxage=30');
    const other = await call(NETWORK_COUNT_PATH, 'not-an-agency');
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: 'Atlas does not record this agency.' });
    expect(other.headers.get('Cache-Control')).toBeNull();
    expect(other.headers.get('Access-Control-Allow-Origin')).toBe(SITE_URL);
  });

  it('serves the counts by hour, edge-cached, with the site as CORS origin', async () => {
    const res = await call(NETWORK_BY_HOUR_PATH, agency);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=900');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(SITE_URL);
    const body = await res.json() as { agency: string; hours: Record<string, unknown> };
    expect(body.agency).toBe(agency);
    expect(Object.keys(body.hours).length).toBeGreaterThan(0);
    expect(Object.values(body.hours)[0]).toEqual(network);
  });

  it('answers 404 by hour for an empty day (cached) and an agency it does not record (not cached)', async () => {
    const none = await call(NETWORK_BY_HOUR_PATH, agency, true);
    expect(none.status).toBe(404);
    expect(await none.json()).toEqual({ error: 'The recorder has no counts for that day.' });
    expect(none.headers.get('Cache-Control')).toBe('public, max-age=300, s-maxage=900');
    const other = await call(NETWORK_BY_HOUR_PATH, 'not-an-agency');
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: 'Atlas does not record this agency.' });
    expect(other.headers.get('Cache-Control')).toBeNull();
  });
});

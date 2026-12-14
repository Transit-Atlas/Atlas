/**
 * CIV-1101 Part B: the weekly refresh's History sidecar records the week the processor read, for
 * the main feed and a supplemental one (LA Metro's rail shape: a supplemental feed on the old
 * next-service-dates opt-in), and an unchanged feed whose picked week moved keeps its first sidecar.
 * Real MDOT MTA bus + subway fixture (fixtures/mdot-mta-bus-rail), in-memory sidecar store.
 */
import { join } from 'node:path';
import JSZip from 'jszip';
import { zipDir } from './fixtureZip';
import { beforeAll, describe, expect, it } from 'vitest';
import { processAgencyFeeds, type AgencyFeedConfig, type AgencyFeedResult } from '../agencyFeeds.js';
import { buildMergedV2Routes, historyV2InputFor, writeRefreshSidecar } from '../historyRefreshSidecar.js';
import type { HistoryV2Sink } from '../historyV2.js';
import { feedSetSha256, zipSha256 } from '../feedPeek.js';

const FIXTURE = join(import.meta.dirname, 'fixtures/mdot-mta-bus-rail');
const SUBWAY_URL = 'https://mdotmta-gtfs.s3.amazonaws.com/mdotmta_gtfs_metro.zip';
const BUS_URL = 'https://mdotmta-gtfs.s3.amazonaws.com/mdotmta_gtfs_localbus.zip';
// LA Metro shape: the rail supplemental was read on next-service dates by the old picker.
const agency: AgencyFeedConfig = { slug: 'mta-maryland', feedUrl: BUS_URL, supplementalFeedUrls: [SUBWAY_URL], nextServiceDatesFeedUrls: [SUBWAY_URL] };

function memoryStore() {
  const objects = new Map<string, string>();
  const sink: HistoryV2Sink = {
    async put(key, body) {
      const existing = objects.get(key);
      if (existing != null) return existing === body ? 'unchanged' : 'conflict';
      objects.set(key, body);
      return 'written';
    },
  };
  const list = async (prefix: string) => [...objects.keys()].filter(k => k.startsWith(prefix));
  return { objects, store: { sink, peek: async (key: string) => objects.get(key) ?? null, list } };
}

let bus: Buffer;
let subway: Buffer;
const runAt = async (anchor: string) => processAgencyFeeds(bus, [{ url: SUBWAY_URL, buf: subway }], agency, { serviceAnchor: anchor });
const features = (r: AgencyFeedResult) => JSON.parse(r.geojson).features;

beforeAll(async () => {
  bus = await zipDir(join(FIXTURE, 'bus'));
  subway = await zipDir(join(FIXTURE, 'metro-subway'));
});

describe('refresh History sidecar (writeRefreshSidecar)', () => {
  it('stores the date the processor read, for the main and the supplemental feed', async () => {
    const result = await runAt('20260302');
    // Fixed by the fixture's calendars, not read back from the code under test.
    expect(result.referenceDate).toBe('20260304');
    expect(result.supplementalFeatureCounts.map(f => f.referenceDate)).toEqual(['20260304']);
    const { objects, store } = memoryStore();
    const out = await writeRefreshSidecar('mta-maryland', '20260613', features(result), historyV2InputFor(result, bus, [{ url: SUBWAY_URL, buf: subway }]), store);
    const stored = JSON.parse(objects.get('history-v2/mta-maryland/20260613.json')!);
    expect(stored.refDate).toBe('20260304');
    expect(stored.refDateQuality).toMatchObject({ holiday: false, pickedBy: 'vote', weekStart: '20260302' });
    expect(Object.keys(stored.supplementalRoutes ?? {})).toEqual([SUBWAY_URL]);
    // CIV-5721: the set hash covers bus then subway; the main zip's own hash is what its archive key ends with.
    expect(stored.feedSha256).toBe(feedSetSha256([bus, subway]));
    expect(stored.mainZipSha256).toBe(zipSha256(bus));
    expect(out.note).toBe('');
  }, 120_000);

  it('never re-picks for a supplemental feed without the processor\'s date', async () => {
    const result = await runAt('20260302');
    const input = { ...historyV2InputFor(result, bus, [{ url: SUBWAY_URL, buf: subway }]), supplementalReferenceDates: {} };
    await expect(writeRefreshSidecar('mta-maryland', '20260613', features(result), input, memoryStore().store)).rejects.toThrow(/no processor reference date for supplemental feed/);
  }, 120_000);

  it('an unchanged feed whose week moved keeps the period\'s first sidecar, and says so', async () => {
    const { objects, store } = memoryStore();
    const first = await runAt('20260302');
    await writeRefreshSidecar('mta-maryland', '20260613', features(first), historyV2InputFor(first, bus, [{ url: SUBWAY_URL, buf: subway }]), store);
    const before = objects.get('history-v2/mta-maryland/20260613.json');
    const later = await runAt('20260309');
    expect(later.referenceDate).toBe('20260311');
    const out = await writeRefreshSidecar('mta-maryland', '20260613', features(later), historyV2InputFor(later, bus, [{ url: SUBWAY_URL, buf: subway }]), store);
    expect(objects.get('history-v2/mta-maryland/20260613.json')).toBe(before);
    expect(out.note).toBe('; unchanged feed, sidecar kept (period 20260613 read 20260304; this run read 20260311)');
    expect(out.routes).toEqual(JSON.parse(before!).routes);
  }, 240_000);

  it('a different zip with the same period key and week is a logged conflict, judged on this run\'s routes', async () => {
    const { objects, store } = memoryStore();
    const first = await runAt('20260302');
    await writeRefreshSidecar('mta-maryland', '20260613', features(first), historyV2InputFor(first, bus, [{ url: SUBWAY_URL, buf: subway }]), store);
    const before = objects.get('history-v2/mta-maryland/20260613.json')!;
    // Same period and week; one route's weekday reading differs, from a re-zipped (different) file.
    const other = await (await JSZip.loadAsync(bus)).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(other.equals(bus)).toBe(false);
    const fc = features(first);
    const altered = fc.map((f: any) => (f.properties.routeShortName === '69' && f.properties.day === 'Weekday' ? { ...f, properties: { ...f.properties, routeAllDayHeadway: 5, headway: 5 } } : f));
    const out = await writeRefreshSidecar('mta-maryland', '20260613', altered, historyV2InputFor(first, other, [{ url: SUBWAY_URL, buf: subway }]), store);
    expect(objects.get('history-v2/mta-maryland/20260613.json')).toBe(before);
    // CIV-3209: with superseding off, the note also says which routes a superseding sidecar would carry.
    expect(out.note).toBe('; CONFLICT: History sidecar 20260613 already written from a different feed (read 20260304; this run read 20260304); sidecar kept, changes judged on this run\'s routes; would supersede 1 route(s) (69)');
    expect([...objects.keys()].some(k => k.startsWith('history-v2-superseding/'))).toBe(false);
    expect(out.routes).not.toEqual(JSON.parse(before).routes);
    expect(out.routes).toEqual(out.sidecar.routes);
  }, 240_000);
});

describe('superseding sidecars (CIV-3209: a period read again with different figures)', () => {
  const alter = (fc: any[]) => fc.map((f: any) => (f.properties.routeShortName === '69' && f.properties.day === 'Weekday' ? { ...f, properties: { ...f.properties, routeAllDayHeadway: 5, headway: 5 } } : f));

  it('writes a superseding sidecar beside the first one, which never changes, and judges changes on this run', async () => {
    const { objects, store } = memoryStore();
    const first = await runAt('20260302');
    await writeRefreshSidecar('mta-maryland', '20260613', features(first), historyV2InputFor(first, bus, [{ url: SUBWAY_URL, buf: subway }]), store);
    const before = objects.get('history-v2/mta-maryland/20260613.json')!;
    const later = await runAt('20260309');
    const out = await writeRefreshSidecar('mta-maryland', '20260613', alter(features(later)), historyV2InputFor(later, bus, [{ url: SUBWAY_URL, buf: subway }]), { ...store, supersede: true });
    expect(objects.get('history-v2/mta-maryland/20260613.json')).toBe(before);
    const superseding = objects.get('history-v2-superseding/mta-maryland/20260613/20260311.json');
    expect(superseding).toBe(JSON.stringify(out.sidecar));
    expect(out.routes).toEqual(out.sidecar.routes);
    expect(out.note).toBe('; period 20260613 re-read with 1 route(s) (69) changed, superseding sidecar written (kept read 20260304; this run read 20260311)');
  }, 240_000);

  it('compares a later read with the latest superseding sidecar: the same figures write nothing more', async () => {
    const { objects, store } = memoryStore();
    const first = await runAt('20260302');
    const input = historyV2InputFor(first, bus, [{ url: SUBWAY_URL, buf: subway }]);
    await writeRefreshSidecar('mta-maryland', '20260613', features(first), input, store);
    const later = await runAt('20260309');
    const laterInput = historyV2InputFor(later, bus, [{ url: SUBWAY_URL, buf: subway }]);
    await writeRefreshSidecar('mta-maryland', '20260613', alter(features(later)), laterInput, { ...store, supersede: true });
    const keys = [...objects.keys()].sort();
    const again = await writeRefreshSidecar('mta-maryland', '20260613', alter(features(later)), laterInput, { ...store, supersede: true });
    expect([...objects.keys()].sort()).toEqual(keys);
    expect(again.note).toBe('; unchanged feed, sidecar kept (period 20260613 read 20260311; this run read 20260311)');
  }, 360_000);
});

describe('buildMergedV2Routes (CIV-1484: shared by refresh and the two-feed backfill)', () => {
  it('builds the same routes and supplementalRoutes that refresh stores, rail routes listed under their feed', async () => {
    const result = await runAt('20260302');
    const input = historyV2InputFor(result, bus, [{ url: SUBWAY_URL, buf: subway }]);
    const { evidence, built } = await buildMergedV2Routes('mta-maryland', features(result), input);
    const { objects, store } = memoryStore();
    await writeRefreshSidecar('mta-maryland', '20260613', features(result), input, store);
    const stored = JSON.parse(objects.get('history-v2/mta-maryland/20260613.json')!);
    expect(evidence.refDate).toBe('20260304');
    expect(built.routes).toEqual(stored.routes);
    expect(built.supplementalRoutes).toEqual(stored.supplementalRoutes);
    expect(built.supplementalRoutes[SUBWAY_URL].length).toBeGreaterThan(0);
    for (const key of built.supplementalRoutes[SUBWAY_URL]) expect(built.routes[key]).toBeDefined();
    expect(built.collisions).toEqual([]);
  }, 120_000);
});

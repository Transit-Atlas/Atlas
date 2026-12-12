import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds';
import { buildStopRoutes } from '../../shared/stopRoutes';
import { periodEdgeText } from '../../shared/effectiveHeadway';
import { keptRowWords } from '../../shared/keptRowWords';
import { noNumberRowLabel } from '../../shared/noticeCopy';
import type { ShapeProperties } from '../../shared/cardTypes';
import { attachStopEdges, emptyAgencyStopEdges, type AgencyStopEdges } from '../../shared/stopEdges';

// CIV-4437 (#2272): stop cards and the MCP give a row's from / until words and trip counts at the stop itself, not at the row's
// measuring stop. Metro Transit Gold line (route 905), real feed 1796316386 (route 905 only), read on 2026-12-07.
async function fixtureZip(): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures/metrotransit-905-edges');
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('Metro Transit Gold line, weekday Late: words read at the stop (CIV-4437)', () => {
  let fc: GeoJSON.FeatureCollection;
  let edgesFile: AgencyStopEdges;
  beforeAll(async () => {
    vi.stubEnv('ATLAS_BRANCH_READINGS', '1');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-07T12:00:00') });
    const result = await processAgencyFeeds(await fixtureZip(), [], { slug: 'metro-transit' } as never);
    fc = JSON.parse(result.geojson);
    edgesFile = JSON.parse(result.stopEdgesJson);
  }, 120_000);
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const row = (headsign: string) => fc.features.map(f => f.properties as unknown as ShapeProperties)
    .find(p => p.routeId === '905' && p.day === 'Weekday' && p.headsign === headsign && (p as { stopId?: unknown }).stopId == null)!;
  // The stop card's rows as it builds them: the route file's rows, with the stop-edges file's entries for the stop put back.
  const stopRow = (stopId: string, headsign: string, file: AgencyStopEdges | null = edgesFile) => {
    const withEdges = { ...fc, features: attachStopEdges(fc.features, file, [stopId]) };
    const routes = new Set(fc.features.filter(f => (f.properties as ShapeProperties).stopHeadways?.[stopId] != null).map(f => (f.properties as ShapeProperties).routeId!));
    const out = buildStopRoutes({ siblingIdsByAgency: { m: new Set([stopId]) }, routesByAgency: { m: routes }, layers: { m: withEdges }, day: 'Weekday', period: 'late' });
    return out.flatMap(r => r.branches).find(b => b.headsign === headsign);
  };

  // GTFS at Tamarack Rd (57438) toward Woodbury, Late: 11:10 PM, 11:40 PM, 12:10 AM, 12:40 AM. Its measuring stop (Etna St,
  // 57426) has 11:26 PM, 11:56 PM, 12:26 AM.
  it('Tamarack Rd toward Woodbury reads "every 30 until 12:40 AM", its own last bus, not the measuring stop\'s 12:26 AM', () => {
    const woodbury = row('GOLD Woodbury');
    expect(woodbury.rowMeasuringStopEdge?.late).toEqual({ until: 24 * 60 + 26, every: 30 });
    const attached = attachStopEdges(fc.features, edgesFile, ['57438']).map(f => f.properties as unknown as ShapeProperties).find(p => p.routeId === '905' && p.day === 'Weekday' && p.headsign === 'GOLD Woodbury' && (p as { stopId?: unknown }).stopId == null)!;
    expect(attached.stopPeriodEdges?.['57438']?.late).toEqual([23 * 60 + 10, 24 * 60 + 40, 4]);
    expect(stopRow('57438', 'GOLD Woodbury')?.periodText).toBe(periodEdgeText({ until: 24 * 60 + 40, every: 30 }));
  });

  it('the measuring stop itself carries no override and keeps its words', () => {
    expect(edgesFile.edges['57426']).toBeUndefined();
    expect(stopRow('57426', 'GOLD Woodbury')?.periodText).toBe(periodEdgeText({ until: 24 * 60 + 26, every: 30 }));
  });

  // GTFS at Tamarack Rd (57437) toward Downtown St Paul, Late: one trip, 11:28 PM.
  it('Tamarack Rd toward Downtown St Paul reads 1 trip 11 PM-12 AM, not the measuring stop\'s 2', () => {
    const stPaul = row('GOLD Downtown St Paul');
    const attached = attachStopEdges(fc.features, edgesFile, ['57437']).map(f => f.properties as unknown as ShapeProperties).find(p => p.routeId === '905' && p.day === 'Weekday' && p.headsign === 'GOLD Downtown St Paul' && (p as { stopId?: unknown }).stopId == null)!;
    expect(attached.stopPeriodEdges?.['57437']?.late).toEqual([23 * 60 + 28, 23 * 60 + 28, 1]);
    const none = noNumberRowLabel({ nightView: false });
    const atStop = keptRowWords(stPaul, 'late', none, [23 * 60 + 28, 23 * 60 + 28, 1]);
    expect(atStop).toMatch(/^1 trip /);
    expect(atStop).not.toBe(keptRowWords(stPaul, 'late', none));
    expect(stopRow('57437', 'GOLD Downtown St Paul')?.tripsText).toBe(atStop);
  });

  // The route file no longer carries the field (it lives in the stop-edges file, fetched when a card opens).
  it('route features carry no stopPeriodEdges: the map download is unchanged', () => {
    expect(fc.features.filter(f => (f.properties as { stopPeriodEdges?: unknown }).stopPeriodEdges !== undefined)).toEqual([]);
    expect(Object.keys(edgesFile.edges).length).toBeGreaterThan(0);
  });

  // Fallback: no file (missing, or the fetch failed) or an empty file: CIV-4430's rule, so another station's stop keeps only
  // the number (no measuring-stop time); the measuring stop itself keeps the row's own words.
  it('with no file, another stop keeps only the number and the measuring stop reads the row\'s own times', () => {
    const own = periodEdgeText({ until: 24 * 60 + 26, every: 30 });
    expect(stopRow('57438', 'GOLD Woodbury', null)?.periodText).toBeUndefined();
    expect(stopRow('57438', 'GOLD Woodbury', emptyAgencyStopEdges())?.periodText).toBeUndefined();
    expect(stopRow('57426', 'GOLD Woodbury')?.periodText).toBe(own);
    expect(attachStopEdges(fc.features, null, ['57438']).every(f => (f.properties as { stopPeriodEdges?: unknown }).stopPeriodEdges === undefined)).toBe(true);
  });
});

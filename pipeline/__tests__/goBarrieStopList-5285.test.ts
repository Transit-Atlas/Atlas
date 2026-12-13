import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processAgencyFeeds } from '../agencyFeeds';
import type { ShapeProperties } from '../../shared/cardTypes';

// CIV-5285 (Atlas-Internal#1644): stops before a row's first listed stop along the drawn line that have a value in some part of
// the day but no all-day one start the row's stop list. GO Transit Barrie line, real feed 20261203115515 (route 11260127-BR,
// Tuesday 2026-12-08's service only; the Mon-Fri schedules are identical, so that one service is put on the week's five
// weekdays), read on 2026-12-13.
async function fixtureZip(): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures/go-barrie-5285');
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('GO Barrie, weekday: the southbound row lists every stop from Allandale Waterfront (CIV-5285)', () => {
  let rows: ShapeProperties[];
  beforeAll(async () => {
    vi.stubEnv('ATLAS_BRANCH_READINGS', '1');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T12:00:00') });
    const result = await processAgencyFeeds(await fixtureZip(), [], { slug: 'go' } as never);
    rows = (JSON.parse(result.geojson) as GeoJSON.FeatureCollection).features.map(f => f.properties as unknown as ShapeProperties);
  }, 120_000);
  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const row = (headsign: string) => rows
    .find(p => p.routeId === '11260127-BR' && p.day === 'Weekday' && p.headsign === headsign && (p as { stopId?: unknown }).stopId == null)!;

  // Before the fix: ['AU', 'KC', 'MP', 'RU', 'DW', 'UN'], though the row is drawn from Allandale Waterfront.
  it('southbound stopOrder starts at Allandale Waterfront GO and has all 11 stops in line order', () => {
    expect(row('Union Station GO').stopOrder).toEqual(['AD', 'BA', 'BD', 'EA', 'NE', 'AU', 'KC', 'MP', 'RU', 'DW', 'UN']);
  });

  // Values read with pipeline/stopDataPublish.ts and pipeline/process-core.ts stashed (without the fix) on 2026-12-13; the fix
  // only changes where the list starts, so they are the same with it.
  it('southbound headways and stop values at Aurora and Union are unchanged', () => {
    const south = row('Union Station GO');
    expect(south.headwayByPeriod).toEqual({ amPeak: 25, midday: 60, pmPeak: null, evening: null, late: null, overnight: null });
    expect(south.stopHeadways?.AU).toBe(62);
    expect(south.stopHeadways?.UN).toBe(60);
  });

  it('northbound rows keep their stop lists (same without the fix)', () => {
    expect(row('Allandale Waterfront GO').stopOrder).toEqual(['UN', 'DW', 'RU', 'MP', 'KC', 'AU', 'NE', 'EA', 'BD', 'BA', 'AD']);
    expect(row('Aurora GO').stopOrder).toEqual(['UN', 'DW', 'RU', 'MP', 'KC', 'AU']);
  });
});

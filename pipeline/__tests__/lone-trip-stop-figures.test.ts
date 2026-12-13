/**
 * CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves, never in the route's own
 * figure"). Kingston route 2 weekday toward Division Street: the 6:02 AM trip on its own shape (2108, from VIA Rail) passes St.
 * Lawrence College (S02070) at 6:15, before the regular trips (6:30, every 30). The fixture is processed with and without it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { agencyProcessOptions } from '../agencyFeeds';

type Row = Record<string, unknown> & { directionId?: number; routeShortName: string; day: string; headsign: string; stopId?: unknown };
const LONE_TRIP = 't17';
const STOP = 'S02070';

async function rowsOf(withoutLone: boolean): Promise<Row[]> {
  const config = JSON.parse(readFileSync(resolve(__dirname, '../../config/agencies/kingston.json'), 'utf8'));
  let buffer = readFileSync(resolve(__dirname, 'fixtures/kingston-minimal-gtfs/feed.zip'));
  if (withoutLone) {
    const zip = await JSZip.loadAsync(buffer);
    for (const file of ['trips.txt', 'stop_times.txt']) {
      const text = await zip.file(file)!.async('string');
      const keep = text.split('\n').filter((line, i) => i === 0 || (file === 'trips.txt' ? line.split(',')[2] : line.split(',')[0]) !== LONE_TRIP);
      zip.file(file, keep.join('\n'));
    }
    buffer = await zip.generateAsync({ type: 'nodebuffer' });
  }
  const result = await processGtfsBuffer(buffer, undefined, { ...agencyProcessOptions(config), serviceAnchor: '20261118' });
  return (JSON.parse(result.geojson).features as Array<{ properties: Row }>).map(f => f.properties).filter(p => p.stopId == null);
}

describe('a lone trip counts at the stops it serves, never in the route (Kingston 2, CIV-4659)', () => {
  let withLone: Row | undefined;
  let without: Row | undefined;
  let saturday: Row | undefined;
  beforeAll(async () => {
    const pick = (rows: Row[]) => rows.find(p => p.routeShortName === '2' && p.day === 'Weekday' && p.headsign === 'Division Street');
    const rows = await rowsOf(false);
    saturday = rows.find(p => p.routeShortName === '2' && p.day === 'Saturday' && p.headsign === 'Division Street' && p.directionId === 1);
    withLone = pick(rows);
    without = pick(await rowsOf(true));
  }, 120_000);

  it('the row records the lone trips at the stop', () => {
    expect((withLone?.stopLoneDepartures as Record<string, number[]>)[STOP]).toContain(375);
  });

  it('counts the departure at the stop: a Saturday lone trip at 7:01 PM gives its first stop an evening coverage reading it had no value for', () => {
    // Before CIV-4659 this cell was null (the lone trip was in no stop figure); the row's own stop period headway is untouched.
    const row = saturday?.stopPeriodCoverageHeadways as Record<string, Record<string, number | null>>;
    expect(saturday?.stopLoneDepartures).toMatchObject({ '03057': [1141] });
    expect(row['03057'].evening).toBe(239);
    expect((saturday?.stopPeriodHeadways as Record<string, Record<string, number>>)['03057']).toEqual({ pmPeak: 30 });
  });

  it('keeps the weekday figures at St. Lawrence College where the 6:15 AM departure joins a steady every-30 peak', () => {
    const at = (field: string) => (withLone?.[field] as Record<string, Record<string, number | null>>)[STOP];
    expect(at('stopPeriodHeadways')).toMatchObject({ amPeak: 30, midday: 30, pmPeak: 30 });
    expect(at('stopPeriodCoverageHeadways')).toMatchObject({ amPeak: 30 });
  });

  it('leaves every route-level figure as it is without the lone trip', () => {
    // The trip counts, first trip and the by-hour gap tables already count the lone trip (CIV-4537); the frequency figures never do.
    for (const field of ['headwayByPeriod', 'headwayByHour', 'routeFilterHeadwayByPeriod', 'stretchMeta', 'stopOrder', 'tier', 'headway']) {
      expect(withLone?.[field], field).toEqual(without?.[field]);
    }
    expect(withLone?.headwayByPeriod).toMatchObject({ amPeak: 30, midday: 30, pmPeak: 30 });
  });
});

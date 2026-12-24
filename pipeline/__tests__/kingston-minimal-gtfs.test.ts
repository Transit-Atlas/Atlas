/**
 * CIV-2039: Kingston's feed is the bare minimum GTFS (no calendar.txt, no direction_id, route 2's buses to the VIA station
 * headed "Not In Service"), so it runs the pipeline's fallback paths that few other agencies reach: calendar synthesis (#1538),
 * direction inference (#1542) and destinations read from stop signs (CIV-6742). This golden test processes a trimmed copy of the real feed
 * with Kingston's own config, so a change that breaks any of them fails here. Fixture source and licence: fixtures/kingston-minimal-gtfs/SOURCE.md.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { agencyProcessOptions } from '../agencyFeeds';

type Row = { routeShortName: string; day: string; directionId: number; headsign: string; stopId?: unknown; headwayByPeriod?: Record<string, number | null>; routeFilterHeadwayByPeriod?: Record<string, number | null>; worstDirectionPeriodCoverageHeadway?: Record<string, number | null> };


describe('Kingston minimal GTFS, golden (CIV-2039)', () => {
  let rows: Row[] = [];
  beforeAll(async () => {
    const config = JSON.parse(readFileSync(resolve(__dirname, '../../config/agencies/kingston.json'), 'utf8'));
    const result = await processGtfsBuffer(readFileSync(resolve(__dirname, 'fixtures/kingston-minimal-gtfs/feed.zip')), undefined, { ...agencyProcessOptions(config), serviceAnchor: '20261118' });
    rows = (JSON.parse(result.geojson).features as Array<{ properties: Row }>).map(f => f.properties).filter(p => p.stopId == null);
  }, 60_000);
  const row = (route: string, day: string, headsign: string) => rows.find(p => p.routeShortName === route && p.day === day && p.headsign === headsign);

  it('reads every day of the week from calendar_dates alone (#1538)', () => {
    for (const day of ['Weekday', 'Saturday']) for (const route of ['2', '19']) expect(rows.some(p => p.routeShortName === route && p.day === day)).toBe(true);
  });

  // CIV-6742 (Atlas-Internal#2016): they were dropped as garage runs, so the whole direction to the VIA station was missing. The city's
  // printed timetable (effective September 7, 2026) lists them "To Train Station", every 30 minutes on weekdays.
  it('route 2 keeps its direction to the VIA station, named from its stops, and nothing is headed "Not In Service"', () => {
    expect(rows.filter(p => /not in service/i.test(p.headsign ?? ''))).toEqual([]);
    // The fixture's Saturday (Nov 21) also has 5 detour trips that start downtown, in a row of their own.
    for (const day of ['Weekday', 'Saturday']) {
      const back = row('2', day, 'Division Street')?.directionId;
      const toVia = rows.find(p => p.routeShortName === '2' && p.day === day && p.headsign === 'Train Station' && p.directionId !== back);
      expect(toVia?.headwayByPeriod).toMatchObject({ amPeak: 30, midday: 30, pmPeak: 30 });
    }
  });

  it('Kingston has no notice saying trips were removed', () => {
    expect(JSON.parse(readFileSync(resolve(__dirname, '../../config/agencies/kingston.json'), 'utf8')).correctionNotices).toBeUndefined();
  });

  // Without the VIA direction the map's weekday figure read its worst direction from the 4 trips back to the terminal.
  it('route 2 runs every 30 both ways, so its worst direction on weekdays is no longer the few trips back to the terminal', () => {
    for (const day of ['Weekday', 'Saturday']) expect(row('2', day, 'Division Street')?.headwayByPeriod).toMatchObject({ amPeak: 30, midday: 30, pmPeak: 30 });
    expect(row('2', 'Weekday', 'Division Street')?.worstDirectionPeriodCoverageHeadway).toMatchObject({ midday: 31, evening: 60 });
  });

  it('route 19, a one-way loop, keeps its figures: weekday every 30 with a 3-hour afternoon gap, Saturday every 30 (#1542)', () => {
    expect(row('19', 'Weekday', 'Cataraqui Centre')?.routeFilterHeadwayByPeriod).toEqual({ amPeak: null, midday: 30, pmPeak: 179, evening: 60, late: null, overnight: null });
    expect(row('19', 'Saturday', 'Cataraqui Centre')?.routeFilterHeadwayByPeriod).toEqual({ amPeak: 30, midday: 30, pmPeak: 30, evening: 60, late: null, overnight: null });
  });
});

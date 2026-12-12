import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { alignedSharedRuns, contiguousSharedRuns } from '../sharedStretch';
import { fixtureZipWithout } from './fixtureZipWithout';
import { agencyTestOptions } from './agencyTestOptions';

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function weekdayRows(fixture: string, slug: string): Promise<any[]> {
  const result = await processGtfsBuffer(await fixtureZip(fixture), undefined, agencyTestOptions(slug));
  return JSON.parse(result.geojson).features
    .map((feature: any) => feature.properties)
    .filter((p: any) => p.stopId == null && p.day === 'Weekday');
}

/** A row's published stop value in one period, stop by stop along its stopOrder (null: none). */
const periodRow = (p: any, pk: string): Array<number | null> =>
  (p.stopOrder as string[]).map(stopId => p.stopPeriodHeadways?.[stopId]?.[pk] ?? null);

/** Compact expected rows: "22x24,21x20" is 22 at 24 stops then 21 at 20 stops; "-" is no value. */
const runs = (spec: string): Array<number | null> => spec.split(',').flatMap(part => {
  const [value, count] = part.split('x');
  return Array.from({ length: Number(count ?? 1) }, () => (value === '-' ? null : Number(value)));
});

describe('a rush-hour-only bus pattern reads what serves its stops in its own rush period (CIV-850)', () => {
  // CIV-4022: LA Metro 40 direction 0 (real feed, June-December 2026 timetable, every weekday trip) no longer has a
  // rush-only pattern. Its all-day trips end at the closed "Division 13 Layover"; they are now named after their last
  // stop riders can use, Patsaouras Transit Plaza, and join the PM pattern of that name (the Division 13 line's stops
  // minus its layover), so there is one all-day row. The CIV-850 read itself is guarded on LA Metro 105's Washington
  // Fairfax rush row below.
  let rows: any[];
  beforeAll(async () => { rows = (await weekdayRows('lacmta-40-weekday', 'lacmta')).filter(p => p.routeShortName === '40' && p.directionId === 0); });
  const row = (headsign: string) => rows.find(p => p.headsign === headsign);

  it('LA Metro 40: the Division 13 trips join Patsaouras, one all-day row (CIV-4022)', () => {
    expect(row('Division 13 Layover')).toBeUndefined();
    expect(rows.filter(p => p.headsign === 'Patsaouras Transit Plaza')).toHaveLength(1);
    const p = row('Patsaouras Transit Plaza');
    expect(p).toMatchObject({ headway: 10, tier: '60', serviceClass: 'regular' });
    expect(p.headwayByPeriod).toMatchObject({ amPeak: 11, midday: 10, pmPeak: 10, evening: 31 });
    expect(periodRow(p, 'midday')).toEqual(runs('10x85,-,10'));
    // PM from stop 1: every departure 15:00-19:00 is now its own (GTFS: 17, gaps 10-14 then 18-24 after 17:20), refused
    // as uneven, so the stops read the longest wait; from stop 45 every 10-11. Stop 86 is drop-off only (CIV-1071).
    expect(periodRow(p, 'pmPeak')).toEqual(runs('24x4,23,24x2,23,24,23x15,20x5,19,20x4,19x10,11x17,10x24,-,10'));
    // AM from stop 68: the departure list opens with a 23-minute gap (GTFS), so those stops read 23.
    expect(periodRow(p, 'amPeak')).toEqual(runs('10x6,9,10x5,9,10,9,10x52,23x18,-,23'));
  });
});

describe('what a rush-hour-only pattern still never changes (#720, CIV-850)', () => {
  it('LA Metro 105: the Washington Fairfax rush trips never lift the Marlton / King headline (CIV-209), and Fairfax gains no midday', async () => {
    const rows = (await weekdayRows('lacmta-105', 'lacmta')).filter(p => p.directionId === 0);
    // CIV-4022: the trunk (renamed from the closed "Division 7 Layover" to Santa Monica / San Vicente) is now in Marlton /
    // King's pool, so the line reads 10, not 27. What this guards: the rush trips do not lift it; a control run without
    // the Washington Fairfax trips reads the same headline.
    const control = (JSON.parse((await processGtfsBuffer(await fixtureZipWithout('lacmta-105', 'Washington Fairfax Hub'), undefined, agencyTestOptions('lacmta'))).geojson)
      .features.map((f: any) => f.properties) as any[])
      .find(p => p.stopId == null && p.day === 'Weekday' && p.directionId === 0 && p.headsign === 'Martin Luther King Jr / Crenshaw');
    expect(control).toMatchObject({ headway: 10 });
    expect(rows.find(p => p.headsign === 'Martin Luther King Jr / Crenshaw')).toMatchObject({ headway: control.headway, tier: control.tier });
    const fairfax = rows.find(p => p.headsign === 'Washington Fairfax Hub');
    expect(fairfax).toMatchObject({ headway: null, serviceClass: 'time-limited' });
    expect(fairfax.headwayByPeriod).toMatchObject({ amPeak: null, midday: null, pmPeak: 20 });
    for (const pk of ['amPeak', 'midday']) expect(periodRow(fairfax, pk).every(v => v == null)).toBe(true);
    // CIV-850 (moved here from LA Metro 40, CIV-4022): in its own PM peak the rush row reads every bus serving its stops,
    // the trunk's and Marlton / King's with its own (every 10-11 from stop 2), not its own every 20.
    expect(periodRow(fairfax, 'pmPeak')).toEqual(runs('-,11x8,10x40'));
  // Heavy: processes the fixture feed more than once (a control run without the rush trips), ~5.5 s in CI.
  }, 20_000);

  it('CDTA 233 to Pearl & Hudson stays 385', async () => {
    const rows = await weekdayRows('cdta-233', 'cdta');
    expect(rows.find(p => p.directionId === 1 && p.headsign === 'Pearl & Hudson')).toMatchObject({ headway: 385 });
  }, 60_000); // timed out at 5 s in the refresh job's full suite under load (2026-12-11)

  it('a skip-stop rush express never reads its local where it skips stops (ETS 202)', async () => {
    // Real ETS feed, route 202 eastbound weekday: the AM Kingsway TC Express serves the local's
    // first 10 stops, skips its next 6, then serves its last 3. In order, every express stop is a
    // local stop, so an ordered alignment is one run over all 13; stop for stop, only the first 10.
    const rows = (await weekdayRows('edmonton-202', 'edmonton')).filter(p => p.directionId === 0);
    const express = rows.find(p => p.headsign === 'Kingsway Tc Express');
    const local = rows.find(p => p.headsign === 'Kingsway RAH Transit Centre');
    expect(alignedSharedRuns(express.stopOrder, local.stopOrder)).toEqual([[0, 12]]);
    const [header, ...lines] = readFileSync(resolve(__dirname, 'fixtures', 'edmonton-202', 'stops.txt'), 'utf8').trim().split('\n');
    const col = header.split(',');
    const stopsById = new Map(lines.map(line => line.split(',')).map(f => [f[col.indexOf('stop_id')], { lat: Number(f[col.indexOf('stop_lat')]), lon: Number(f[col.indexOf('stop_lon')]) }]));
    expect(contiguousSharedRuns(express.stopOrder, local.stopOrder, stopsById)).toEqual([[0, 9]]);
    expect(express).toMatchObject({ serviceClass: 'time-limited', headway: null });
    // Its last stop is drop-off only: no departures, no value (CIV-1071).
    expect(periodRow(express, 'amPeak')).toEqual(runs('20x12,-'));
    expect(periodRow(express, 'pmPeak')).toEqual(runs('-x13'));
  });
});

describe('the rush-pool read skips a skip-stop express (CIV-850)', () => {
  it('an express stopping at every other local stop keeps its own PM values', async () => {
    // Synthetic: local X1 every 10 all day over 20 stops; a PM express every 10, 5 minutes after
    // it, at every other stop. Each express stop is a local stop in order, so an ordered alignment
    // pools the two (every 5); no 5 consecutive local stops are express stops, so the read
    // must not happen and the express keeps its own every 10.
    const rows = (await weekdayRows('synthetic-skip-stop-express', 'synthetic')).filter(p => p.routeShortName === 'X1');
    const express = rows.find(p => p.headsign === 'Express Downtown');
    expect(express).toMatchObject({ serviceClass: 'time-limited', headway: null });
    expect(periodRow(express, 'pmPeak')).toEqual(runs('10x10'));
    expect(periodRow(rows.find(p => p.headsign === 'Downtown'), 'pmPeak')).toEqual(runs('10x20'));
  });
});

describe('contiguousSharedRuns (CIV-850)', () => {
  const stops = new Map(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id, i) => [id, { lat: 0, lon: i * 0.01 }]));
  it('keeps a run that serves every stop of the other pattern, at least 5 stops and 1 km', () => {
    expect(contiguousSharedRuns(['a', 'b', 'c', 'd', 'e', 'f'], ['x', 'a', 'b', 'c', 'd', 'e', 'f', 'y'], stops)).toEqual([[0, 5]]);
  });
  it('breaks at a skipped stop, where an ordered alignment does not', () => {
    const express = ['a', 'b', 'c', 'e', 'f', 'g', 'h'];
    const local = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    expect(alignedSharedRuns(express, local)).toEqual([[0, 6]]);
    expect(contiguousSharedRuns(express, local, stops)).toEqual([]);
  });
});

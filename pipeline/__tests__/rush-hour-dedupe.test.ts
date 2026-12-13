import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { fixtureZipWithout } from './fixtureZipWithout';
import { agencyTestOptions } from './agencyTestOptions';

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('a rush-hour-only pattern never takes an all-day slot (#720, dedupe Step 3c)', () => {
  it('MBTA 7 to City Point keeps its all-day line, not the longer PM pattern every 6', async () => {
    // Real MBTA feed (fall 2026), route 7 outbound, weekday. Headsign "City Point" has an
    // all-day pattern from stop 16535 (26 trips, every 40-45 at midday) and a PM pattern from
    // 6535, one stop further out (22 trips 16:24-18:58, every 6). Once #720 rated steady peak
    // service, the PM pattern took the slot as the longer line: headline 6, part-time.
    const result = await processGtfsBuffer(await fixtureZip('mbta-7-weekday'), undefined, { slug: 'mbta' });
    const cityPoint = JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 0 && p.headsign === 'City Point');
    expect(cityPoint).toMatchObject({ headway: 36, tier: 'infrequent', serviceClass: 'regular' });
    expect(cityPoint.headwayByPeriod).toMatchObject({ midday: 36, pmPeak: 6 });
  });

  const weekdayLine = async (fixture: string, slug: string, dir: number, headsign: string) => {
    const result = await processGtfsBuffer(await fixtureZip(fixture), undefined, agencyTestOptions(slug));
    return JSON.parse(result.geojson).features
      .map((feature: any) => feature.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === dir && p.headsign === headsign);
  };

  it("a rush-hour sibling's trips never lift a thin line's pooled headline (LA Metro 105, CDTA 233)", async () => {
    // LA Metro 105 to Marlton / King: a thin line read 27 (worst pooled reading on its stops).
    // Once the PM pattern to Washington Fairfax Hub was rated, its trips pooled at the shared
    // stops and the line read 10, the trunk's peak.
    // CIV-209: no stop on the line is graded, so it keeps today's rule (worst pooled reading on its stops).
    // CIV-4022: the trunk's trips to the closed "Division 7 Layover" are now named Santa Monica / San Vicente and join
    // that pattern, so the trunk is in Marlton / King's pool and the line reads 10 (27 before). The rule this guards is
    // checked against a control run with the Washington Fairfax rush trips taken out: the headline is the same either way.
    const marlton = await weekdayLine('lacmta-105', 'lacmta', 0, 'Martin Luther King Jr / Crenshaw');
    const result = await processGtfsBuffer(await fixtureZipWithout('lacmta-105', 'Washington Fairfax Hub'), undefined, agencyTestOptions('lacmta'));
    const control = JSON.parse(result.geojson).features.map((feature: any) => feature.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 0 && p.headsign === 'Martin Luther King Jr / Crenshaw');
    expect(control).toMatchObject({ headway: 10 });
    expect(marlton).toMatchObject({ headway: control.headway, tier: control.tier, serviceClass: control.serviceClass });
    // CDTA 233 to Pearl & Hudson: three trips a day (04:13, 05:27, 17:02) read 34 once the
    // rush-hour pattern to ESP/Downtown Albany pooled with it, against 385 before.
    expect(await weekdayLine('cdta-233', 'cdta', 1, 'Pearl & Hudson')).toMatchObject({ headway: 385 });
  // Heavy: processes the fixture feed more than once (a control run without the rush trips), ~5.5 s in CI.
  }, 60_000); // CIV-ops 2026-12-11: timed out at 20 s in the refresh job's full suite under load

  it('a rush-hour-only pattern still takes a slot from a pattern with no rating at all (Pittsburgh G3, #1174)', async () => {
    // Pittsburgh Regional Transit G3 inbound, official feed S1000171 (Oct 2026), trimmed to G3:
    // 5 AM trips every 30 on shp-G3-02 (13 stops) and 2 PM trips on shp-G3-01 (17 stops). The
    // PM pattern has no headway and no period value; it took the slot first, and the unrated AM
    // pattern tied and lost, leaving a line with no stops and no value.
    const inbound = await weekdayLine('prt-g3-weekday', 'port-authority-pa', 1, 'INBOUND-DOWNTOWN');
    expect(inbound).toMatchObject({ headway: 30, tier: '30' });
    expect(inbound.headwayByPeriod).toMatchObject({ amPeak: 30 });
    expect(inbound.stopOrder).toHaveLength(13);
    // Outbound, where the AM pattern arrived first, is unchanged.
    const outbound = await weekdayLine('prt-g3-weekday', 'port-authority-pa', 0, 'OUTBOUND-UNIVERSITY BLVD PARK AND RIDE');
    expect(outbound).toMatchObject({ headway: 31 });
  });
});

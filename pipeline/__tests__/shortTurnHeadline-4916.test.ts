import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { processGtfsBuffer } from '../process-core';

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

// CIV-4916 (Ryan, 2026-12-11): "The headline wait is read on the stretch the full line and its short-turn version both serve."
describe('a full line drawn over its short turn reads its headline on the stretch both serve (CIV-4916)', () => {
  // Real OC Transpo feed (Wednesday service of 2026-12-11, cut to route 86). Toward Antares: 27 trips end at stop 121, and 11
  // go on to stop 7835 (09:23 to 24:34). The full line is drawn; its own few trips past 121 read every 150 when they set
  // the headline.
  it('OC Transpo 86 weekday to Antares: drawn to stop 7835, every 31 and tier 60, not the full line\'s own 150', async () => {
    const result = await processGtfsBuffer(await fixtureZip('octranspo-86-weekday'), undefined, { slug: 'octranspo' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 1 && p.headsign === 'Antares');
    expect(row.stopOrder).toContain('7835');
    expect(row.headway).toBe(31);
    // The tier is graded on the same stretch: the stops past 121 neither drag it nor refuse its lift (it read infrequent).
    expect(row.tier).toBe('60');
    expect(row.headwayByPeriod).toMatchObject({ amPeak: 30, midday: 30, pmPeak: 29, evening: 30 });
  }, 20_000);

  // Real RTC Southern Nevada feed (Saturday service 3402, cut to route 203 toward Lamb & Craig). The short turn ends at stop
  // 1571; the full line also stops at 1572 just before it, a stop the short turn never serves, so it has no stop grade.
  it('rtcsnv 203 Saturday: tier 30, not refused by 1572, a stop only the full line makes before the short turn\'s end', async () => {
    const result = await processGtfsBuffer(await fixtureZip('rtcsnv-203-saturday'), undefined, { slug: 'rtcsnv' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Saturday' && p.directionId === 0);
    expect(row.stopOrder).toEqual(expect.arrayContaining(['1572', '1571', '1614']));
    expect(row.headway).toBe(20);
    expect(row.tier).toBe('30');
    // The stretch reads to 5993, the short turn's last boarding stop, so its evening trips count too.
    expect(row.headwayByPeriod).toMatchObject({ amPeak: 21, midday: 20, pmPeak: 21, evening: 29 });
  }, 20_000);

  // Real TTC feed (Saturday service 2, cut to route 305 toward Broadview). The full line runs more often on the shared
  // stretch than the short turn ending at 2115, so the stretch starts from the full line's own figure.
  it('TTC 305 Saturday to Broadview: every 20 and tier 30, not the short turn\'s own 27 and infrequent', async () => {
    const result = await processGtfsBuffer(await fixtureZip('ttc-305-saturday'), undefined, { slug: 'ttc' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Saturday' && p.directionId === 0);
    expect(row.stopOrder.at(-1)).toBe('1755');
    expect(row.headway).toBe(20);
    expect(row.tier).toBe('30');
    expect(row.headwayByPeriod).toMatchObject({ late: 15, overnight: 20 });
  }, 20_000);

  // Real RTC Québec feed (weekday service, cut to route 82 toward Lac-Saint-Charles). The short turn's trips only drop off
  // at its last stop, 2772 (pickup_type 1), so the stretch is read to the stop before it, where they still board.
  it('RTC 82 weekday to Lac-Saint-Charles: drawn to 4824, every 59 on the stretch, not the full line\'s own 117', async () => {
    const result = await processGtfsBuffer(await fixtureZip('rtc-82-weekday'), undefined, { slug: 'rtc' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 1);
    expect(row.stopOrder.at(-1)).toBe('1:4824');
    expect(row.headway).toBe(59);
    expect(row.headwayByPeriod).toMatchObject({ amPeak: 37, midday: 59, pmPeak: 30, evening: 60 });
  }, 20_000);
});

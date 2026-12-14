import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { offEndTimesPerRow, offEndTripsPerRow } from '../frequencyTemplates';

// CIV-5487 (#1701): RTL 98 runs 9 weekday trips to Parent. The 23:06 runs its own shape, which skips the row's end stop,
// so the off-end count read 9 while the hours held 8 and no 11 PM trip. The trips the day count adds now count in the
// hours and span too, each read at the last row stop it serves (accuracy first).
async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('off-end trips reach the hours and span (CIV-5487)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-12T12:00:00') }); });
  afterAll(() => { vi.useRealTimers(); });

  it('RTL 98 Parent: 9 trips a weekday, the hours hold all 9 with the 11 PM trip', async () => {
    const result = await processGtfsBuffer(await fixtureZip('rtl-98-weekday'), undefined, { slug: 'rtl' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 0);
    expect(row.departuresInDay).toBe(9);
    const hours = row.departuresByHour as Record<string, number>;
    expect(Object.values(hours).reduce((a, b) => a + b, 0)).toBe(9);
    expect(hours['23']).toBe(1);
    expect(row.departureSpan.last).toBeGreaterThanOrEqual(23 * 60);
  });

  it('reads each off-end trip at the last row stop it serves, on the row the count gives it', () => {
    const rows = [['a', 'b', 'c', 'd'], ['x', 'y', 'z']];
    const trips = [
      new Map([['a', 600], ['b', 605], ['c', 610]]), // skips d: row 0, read at c
      new Map([['a', 700], ['b', 705], ['c', 710], ['d', 715]]), // reaches the end: on the list already
      new Map([['x', 800], ['y', 805]]), // skips z: row 1, read at y
      new Map([['a', 900]]), // runs too little of any line
    ];
    expect(offEndTimesPerRow(rows, trips)).toEqual([[610], [805]]);
    expect(offEndTripsPerRow(rows, trips.map(t => new Set(t.keys())))).toEqual([1, 1]);
  });
});

// CIV-5684 (Atlas-Internal#1774): the row's stop list runs to the line's last stop. Past 5042 (62% along) the stops have an AM
// peak value but no all-day one, and the list stopped there, so the row read as ending mid-route.
describe('RTL 98 Parent stop list runs to the end of the line (CIV-5684)', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-12T12:00:00') }); });
  afterAll(() => { vi.useRealTimers(); });
  it('lists the stops past 5042, ending where the trips end', async () => {
    const result = await processGtfsBuffer(await fixtureZip('rtl-98-weekday'), undefined, { slug: 'rtl' });
    const row = JSON.parse(result.geojson).features.map((f: any) => f.properties)
      .find((p: any) => p.stopId == null && p.day === 'Weekday' && p.directionId === 0);
    const order = row.stopOrder as string[];
    expect(order.indexOf('5042')).toBeGreaterThan(-1);
    expect(order.indexOf('4558')).toBeGreaterThan(order.indexOf('5042'));
    expect(order.length).toBeGreaterThan(20);
    expect((row.stopPositions as number[]).at(-1)).toBeGreaterThan(0.9);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { processGtfsBuffer } from '../process-core';
import { headwayToTierOn } from '../headway-utils';

// Count the real processing runs, so the guard test below can fail if a fixture is processed twice.
vi.mock('../process-core', async importOriginal => {
  const actual = await importOriginal<typeof import('../process-core')>();
  return { ...actual, processGtfsBuffer: vi.fn(actual.processGtfsBuffer) };
});

async function fixtureZip(name: string): Promise<Buffer> {
  const dir = resolve(__dirname, 'fixtures', name);
  const zip = new JSZip();
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

// One fixture with one slug is processed once per file, however many tests ask it questions.
// Each caller still parses the geojson fresh, so no test can affect another through the result.
const processed = new Map<string, Promise<Awaited<ReturnType<typeof processGtfsBuffer>>>>();
function processFixture(name: string, slug: string) {
  const key = `${name}|${slug}`;
  let result = processed.get(key);
  if (!result) {
    result = (async () => processGtfsBuffer(await fixtureZip(name), undefined, { slug }))();
    processed.set(key, result);
  }
  return result;
}

async function line(name: string, slug: string, day: string, headsign: string): Promise<any> {
  const result = await processFixture(name, slug);
  return JSON.parse(result.geojson).features.map((f: any) => f.properties)
    .find((p: any) => p.stopId == null && p.day === day && p.headsign === headsign);
}

/** The stop tiers along the line, collapsed to runs ('-' for a stop with no grade). */
function tierRuns(p: any): string[] {
  const runs: string[] = [];
  for (const stopId of p.stopOrder as string[]) {
    const t = p.stopTiers?.[stopId] ?? '-';
    if (runs[runs.length - 1] !== t) runs.push(t);
  }
  return runs;
}

// CIV-152: every drawn stop carries its every-gap grade on its pooled list, the method the
// route tier uses, so the map can colour the line section by section without showing a stop
// better than its own gaps allow.
describe('stopTiers', () => {
  // Keep this test first in the block: it must be the first to touch the cta fixture, so the
  // count covers only its two reads. Without processFixture each read processed the feed again.
  it('two questions about one fixture process it once', async () => {
    const south = await line('cta-j14-saturday', 'cta', 'Saturday', '103rd Street & Stony Island Garage Terminal');
    const pooled = await line('cta-j14-saturday', 'cta', 'Saturday', 'Madison & Jefferson');
    expect(south.headway).toBe(10);
    expect(pooled.headway).toBe(10);
    expect(vi.mocked(processGtfsBuffer)).toHaveBeenCalledTimes(1);
  });

  it('cta J14 Saturday southbound: the route tier is the worst stop grade, 20, not the origin\'s 15', async () => {
    // The evening gap is 14 at the garage origin (15 by grace) but widens to 18 from the sixth
    // stop on, which grades 20: the line is every 20 by its own rule at 29 of 34 stops.
    const p = await line('cta-j14-saturday', 'cta', 'Saturday', '103rd Street & Stony Island Garage Terminal');
    expect(p.headway).toBe(10);
    expect(tierRuns(p)).toEqual(['15', '20']);
    expect(p.tier).toBe('20');
  });

  it('cta J14 Saturday: the 4-trip Madison & Jefferson shape is graded by the pooled trunk at every stop', async () => {
    // Real CTA feed (2026-11-30), route J14 Saturday, shapes thinned 10x. The drawn shape has
    // four trips of its own (CIV-150: it read 455 before #690); every stop pools with the
    // every-10 service, so the stops grade 15 and 10. The tier stays infrequent: the shape's own
    // terminal, Madison & Jefferson (stop 456), one stop past the main terminal, sees only these
    // six trips (04:30-06:20 and 20:40), has no all-day reading and so no grade, and a stop of
    // the own pattern without a grade refuses the lift (#728's rule). It never drags the tier
    // either: the published grades alone would read 15.
    const p = await line('cta-j14-saturday', 'cta', 'Saturday', 'Madison & Jefferson');
    expect(p.headway).toBe(10);
    expect(p.tier).toBe('infrequent');
    expect(p.stopTiers['456']).toBeUndefined();
    expect(Object.keys(p.stopTiers)).toHaveLength(p.stopOrder.length);
    expect(tierRuns(p)).toEqual(['15', '10', '15']);
  });

  it('ttc 96 weekday York Mills via Martin Grove: the shared trunk grades 10, the branch-only stretches 20', async () => {
    // Real TTC feed, route 96 eastbound weekday (fixture of #772). Where 96A, 96B and 96C run
    // together the pooled list grades every 10; the stretches only this branch serves keep 20.
    const p = await line('ttc-96-weekday-east', 'ttc', 'Weekday', 'York Mills via Martin Grove and Westhumber');
    expect(p.tier).toBe('20');
    expect(p.headway).toBe(17);
    expect(tierRuns(p)).toEqual(['20', '10', '20', '10', '15']);
    // A stop's tier is never better than its headway's tier.
    for (const stopId of p.stopOrder as string[]) {
      const hw = p.stopHeadways[stopId];
      if (hw == null) continue;
      const byHeadway = hw <= 10 ? '10' : hw <= 15 ? '15' : hw <= 20 ? '20' : hw <= 30 ? '30' : hw <= 60 ? '60' : 'infrequent';
      expect(['10', '15', '20', '30', '60', 'infrequent'].indexOf(p.stopTiers[stopId])).toBeGreaterThanOrEqual(['10', '15', '20', '30', '60', 'infrequent'].indexOf(byHeadway));
    }
  });
});

describe('headwayToTierOn', () => {
  it('caps a stop grade on the route\'s own scale: a 4-minute people mover is 5, not the surface 10', () => {
    expect(headwayToTierOn(4, [5, 8, 10, 15, 30, 60])).toBe('5');
    expect(headwayToTierOn(6, [5, 8, 10, 15, 30, 60])).toBe('8');
    expect(headwayToTierOn(4, [10, 15, 20, 30, 60])).toBe('10');
    expect(headwayToTierOn(75, [10, 15, 20, 30, 60])).toBe('infrequent');
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prepareAgencyRouteFeaturesForTiles } from '../prepareAgencyRoutesForTiles';
import { processGtfsBuffer } from '../process-core';
import { STRETCH_SHADOW_KEYS } from '../tripSetShadow';
import { fixtureSameNameRoutes } from './fixtureAgencyNames';
import { cardLinesFor } from '../../mcp/atlasData/cardLines';
import type { TimePeriod } from '../../shared/cardTypes';

/**
 * CIV-6520: OC Transpo 62 from the feed to the card's lines. Westbound buses take one path to Stittsville until late morning and another
 * for the rest of the day; only the first is drawn, so the card had no line to Stittsville from midday on. Its weekday trips, cut from
 * the archived feed for Tuesday, January 12, 2027.
 */
describe('OC Transpo 62 westbound, feed to card (CIV-6520)', () => {
  const FLAGS = ['ATLAS_BRANCH_READINGS', 'ATLAS_HEADLINE_FROM_TRUNK', 'ATLAS_PIECES_BY_TRIPS', 'ATLAS_PIECE_READING'];
  const before = FLAGS.map(f => process.env[f]);
  let rows: any[] = [];
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00') });
    FLAGS.forEach(f => { process.env[f] = '1'; });
    const dir = resolve(__dirname, 'fixtures/octranspo-62-weekday'), zip = new JSZip();
    for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
    const result = await processGtfsBuffer(await zip.generateAsync({ type: 'nodebuffer' }), undefined, { slug: 'octranspo', sameNameRoutes: fixtureSameNameRoutes('octranspo-62-weekday') });
    rows = JSON.parse(result.geojson).features.map((f: any) => f.properties).filter((p: any) => p.stopId == null && p.day === 'Weekday');
  }, 60_000);
  afterAll(() => { vi.useRealTimers(); FLAGS.forEach((f, i) => { if (before[i] === undefined) delete process.env[f]; else process.env[f] = before[i]; }); });

  it.each(['amPeak', 'midday', 'pmPeak', 'evening'] as TimePeriod[])('%s has a line to Stittsville with a figure', period => {
    const lines = cardLinesFor({ rows } as never, period).flatMap(d => d.lines);
    const line = lines.find(l => /Stittsville/.test(l.label));
    expect(line, JSON.stringify(lines)).toBeDefined();
    expect(line!.value).toMatch(/^every \d/);
  });
});

/**
 * The same feed with the morning path's buses moved to midday, so the two paths alternate and the row keeps one of them. The two paths'
 * shared stop is told to the card, not to the map's tiles.
 */
describe('two alternating paths, feed to card data (CIV-6520)', () => {
  const FLAGS = ['ATLAS_BRANCH_READINGS', 'ATLAS_HEADLINE_FROM_TRUNK', 'ATLAS_PIECES_BY_TRIPS', 'ATLAS_PIECE_READING'];
  const before = FLAGS.map(f => process.env[f]);
  const MORNING_PATH = '8626', LATER_MIN = 300;
  let built: any;
  const shifted = (stopTimes: string) => {
    const [head, ...lines] = stopTimes.trim().split(/\r?\n/), trips = new Set(lines.map(l => l.split(',')).filter(c => c[3] === MORNING_PATH).map(c => c[0]));
    const later = (t: string) => { const [h, m, sec] = t.split(':').map(Number), at = h * 60 + m + LATER_MIN; return [Math.floor(at / 60), at % 60, sec].map(n => String(n).padStart(2, '0')).join(':'); };
    return [head, ...lines.map(l => { const c = l.split(','); return trips.has(c[0]) ? [c[0], later(c[1]), later(c[2]), ...c.slice(3)].join(',') : l; })].join('\n');
  };
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-10T12:00:00') });
    FLAGS.forEach(f => { process.env[f] = '1'; });
    const dir = resolve(__dirname, 'fixtures/octranspo-62-weekday'), zip = new JSZip();
    for (const file of readdirSync(dir)) zip.file(file, file === 'stop_times.txt' ? shifted(readFileSync(resolve(dir, file), 'utf8')) : readFileSync(resolve(dir, file)));
    const feed = await zip.generateAsync({ type: 'nodebuffer' });
    const result = await processGtfsBuffer(feed, undefined, { slug: 'octranspo', sameNameRoutes: fixtureSameNameRoutes('octranspo-62-weekday') });
    built = JSON.parse(result.geojson).features.find((f: any) => f.properties.stopId == null && f.properties.day === 'Weekday' && f.properties.headsign === 'Stittsville');
  }, 90_000);
  afterAll(() => { vi.useRealTimers(); FLAGS.forEach((f, i) => { if (before[i] === undefined) delete process.env[f]; else process.env[f] = before[i]; }); });

  it('the card data names the shared stop, and the map tiles leave it out', () => {
    const f = built;
    expect(typeof f.properties.splitPathStop).toBe('string');
    expect(prepareAgencyRouteFeaturesForTiles([structuredClone(f)], 'octranspo')[0].properties).not.toHaveProperty('splitPathStop');
    expect(STRETCH_SHADOW_KEYS as readonly string[]).toContain('splitPathStop');
  });
});

/**
 * CIV-5858 (Atlas-improvements item 2): King County Metro's streetcars disappeared from History from 2018 on because
 * a past-period rebuild read the zip with the agency's raw config, whose excludeRouteShortNames (CIV-1951) is a
 * map-only exclusion for current feeds. Past-period reads ignore it (historyFeedConfig, CIV-5447); the pinned
 * rebuilders now strip it too, so a post-2018 period keeps the streetcar routes.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { agencyProcessOptions } from '../agencyFeeds';
import { historyFeedConfig } from '../historyFeedConfig';
import { processGtfsBuffer } from '../process-core';

const kcm = JSON.parse(readFileSync(join(import.meta.dirname, '../../config/agencies/kingcountymetro.json'), 'utf8'));

async function sluFixtureZip(): Promise<Buffer> {
  const zip = new JSZip();
  const dir = resolve(import.meta.dirname, 'fixtures/slu-streetcar-calendar-dates-weekdays');
  for (const file of readdirSync(dir)) zip.file(file, readFileSync(resolve(dir, file)));
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function routeShortNames(agency: Record<string, unknown>): Promise<string[]> {
  // force: excluding the fixture's only route leaves an empty feed, which validation rejects.
  const result = await processGtfsBuffer(await sluFixtureZip(), undefined, agencyProcessOptions(agency as never, { force: true }));
  const features = (JSON.parse(result.geojson) as { features: Array<{ properties: Record<string, unknown> }> }).features;
  return features.filter(f => f.properties.stopId == null).map(f => String(f.properties.routeShortName ?? ''));
}

describe('a past-period History read ignores the map-only streetcar exclusion (CIV-5858)', () => {
  it('the raw agency config (current-feed processing) leaves the streetcars out', async () => {
    expect(kcm.excludeRouteShortNames).toEqual(['South Lake Union Streetcar', 'First Hill Streetcar']);
    expect(await routeShortNames({ ...kcm, supplementalFeedUrls: [] })).not.toContain('South Lake Union Streetcar');
  });

  it('the History config keeps the streetcars in a post-2018 period', async () => {
    const names = await routeShortNames({ ...historyFeedConfig(kcm), supplementalFeedUrls: [] });
    expect(names).toContain('South Lake Union Streetcar');
  });

  it('both pinned past-period rebuilders read through historyFeedConfig', () => {
    for (const f of ['../history-v2-notrip-backfill.ts', '../history-v1-grade-reread.ts']) {
      const code = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(code, f).toMatch(/import \{ historyFeedConfig \} from '\.\/historyFeedConfig\.js'/);
      expect(code, f).toMatch(/historyFeedConfig\(listed\)/);
    }
  });
});

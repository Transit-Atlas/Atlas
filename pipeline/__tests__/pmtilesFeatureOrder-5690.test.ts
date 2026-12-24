import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5690: build-pmtiles fetches agencies 6 at a time. Features pushed straight onto the merged lists landed in
// download-finish order, so stop grouping (ties broken by list position) and tippecanoe's densest-drop could change
// the stops tile from run to run (CIV-5544 dry run 49273599082: +4 geometry bytes, same features). Each agency now
// fills its own slot and the slots are merged in the agency index's order after the downloads.
const source = readFileSync(new URL('../build-pmtiles.ts', import.meta.url), 'utf8');
// CIV-6457: each download task's body is readAgencyFiles.
const tasks = source.slice(source.indexOf('async function readAgencyFiles'), source.indexOf('async function collectAgencyFeatures'));

describe('PMTiles features merge in agency order, not download order (CIV-5690)', () => {
  it('download tasks never push onto the merged route or stop lists', () => {
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks).not.toMatch(/\ballRoutes\.push\(|\ballStops\.push\(/);
    expect(tasks).toMatch(/routesByAgency\[agencyIndex\]\.push\(/);
    expect(tasks).toMatch(/stopsByAgency\[agencyIndex\]\.push\(/);
  });
  it('the slots are merged after every download has finished', () => {
    const after = source.slice(source.indexOf('await runWithConcurrency(downloadTasks'));
    expect(after.indexOf('routesByAgency')).toBeGreaterThan(0);
    expect(after.indexOf('stopsByAgency')).toBeLessThan(after.indexOf('runStopClustering('));
  });
});

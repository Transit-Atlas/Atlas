import { describe, expect, it } from 'vitest';
import { liveIndexPath, liveIndexWithKeptAgencies, onlyLiveRunBlocked, staleLiveKeys, type LiveIndex } from './liveData';

// A single-agency --only run of releaseLivePrivate.ts must never unlist or delete the other agencies' files:
// it keeps their previous index entries, protects their files from the stale sweep, and refuses to run at all
// when the previous index cannot be read.
const previous: LiveIndex = { generatedAt: '2026-12-01T00:00:00Z', agencies: { ttc: { figures: true, routes: 3 }, yrt: { figures: true, routes: 2 }, spokane: { figures: false, routes: 0 } } };
const published = ['ttc', 'yrt', 'spokane', 'mbta'];

describe('a --only Live publisher run keeps the other agencies', () => {
  it('seeds the index with the previous entries of agencies it did not build', () => {
    expect(liveIndexWithKeptAgencies(previous, published, ['ttc'])).toEqual({ yrt: { figures: true, routes: 2 }, spokane: { figures: false, routes: 0 } });
    expect(liveIndexWithKeptAgencies(previous, published, undefined)).toEqual({});
    expect(liveIndexWithKeptAgencies(null, published, ['ttc'])).toEqual({});
  });

  it('refuses a --only run with no previous index to keep them from, but not a dry run or a full run', () => {
    expect(onlyLiveRunBlocked(['ttc'], false, null)).toBe(true);
    expect(onlyLiveRunBlocked(['ttc'], false, previous)).toBe(false);
    expect(onlyLiveRunBlocked(['ttc'], true, null)).toBe(false);
    expect(onlyLiveRunBlocked(undefined, false, null)).toBe(false);
  });

  it('never sweeps the files of agencies the run left alone, and still sweeps a built agency\'s dropped files', () => {
    const keys = [liveIndexPath, 'live/ttc/coverage.json', 'live/ttc/routes/old.json', 'live/yrt/coverage.json', 'live/yrt/routes/29.json', 'live/retired/coverage.json'];
    const written = new Set(['live/ttc/coverage.json']);
    // The --only run for ttc protects every other published agency.
    expect(staleLiveKeys(keys, written, ['yrt', 'spokane', 'mbta'])).toEqual(['live/ttc/routes/old.json', 'live/retired/coverage.json']);
    // A full run (nothing protected but failures) still clears dropped and retired files.
    expect(staleLiveKeys(keys, written, [])).toEqual(['live/ttc/routes/old.json', 'live/yrt/coverage.json', 'live/yrt/routes/29.json', 'live/retired/coverage.json']);
  });
});

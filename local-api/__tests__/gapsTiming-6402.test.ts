import { describe, expect, it } from 'vitest';
import { GAPS_TIMING_CACHED, gapsTiming } from '../live-gaps-now';

// CIV-6402: the Worker's "min apart now" answer says where its time went (snapshots, other files, calculation), so the
// split is read from a response header without logging or a second deploy.
describe('min apart now says where its time went (CIV-6402)', () => {
  it('writes whole milliseconds per part, with the snapshot count', () => {
    expect(gapsTiming({ snapshots: 61, snapshotsMs: 8741.4, filesMs: 1203.6, calcMs: 612.2 })).toBe('snapshots;dur=8741;desc="61 snapshots", files;dur=1204, calc;dur=612');
  });
  it('a cached answer says it was cached', () => {
    expect(GAPS_TIMING_CACHED).toBe('cache;desc="hit"');
  });
});

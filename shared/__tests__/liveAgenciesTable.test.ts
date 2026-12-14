import { describe, expect, it } from 'vitest';
import { LIVE_AGENCIES } from '../rules/liveAgencies';
import { RECORDER_SLUGS, RECORDING_SLUGS, liveCloudServes } from '../liveAccess';
import { LIVE_ARCHIVE_SHARDS } from '../liveArchiveFeeds';
import { agencyShows } from '../agencyShows';

/**
 * CIV-4112: the recorder's agency lists all come from the one table (shared/rules/liveAgencies.ts). This is the one place
 * their values are written out on purpose: the values (and order) captured from main before the table existed, so a change
 * to a list, a flag or the row order fails here and has to be made knowingly.
 */
const RECORDER = ['hamilton', 'ttc', 'kingston', 'mbta', 'yrt', 'drt', 'brampton', 'burlington', 'edmonton', 'halifax', 'sfmta', 'spokane', 'grt', 'miway'];
// CIV-5313 (Ryan, 2026-12-12: "Yes start recording GRT and miway"): GRT and MiWay record; GRT stays off the Live map, MiWay joins it (CIV-5307).

describe('the Live agencies table (CIV-4112)', () => {
  it('keeps every derived list exactly as it was', () => {
    expect(Object.keys(LIVE_AGENCIES)).toEqual(RECORDER);
    expect(RECORDER_SLUGS).toEqual(RECORDER);
    expect(RECORDING_SLUGS).toEqual(RECORDER.filter(s => s !== 'spokane'));
    // CIV-4187: what the table's flags said now comes from each agency's `shows` setting, read as the public does.
    expect(RECORDER.filter(s => !agencyShows(s, 'liveAnalysis', 'public'))).toEqual(['spokane']);
    expect(RECORDER.filter(s => !liveCloudServes(s))).toEqual(['kingston', 'mbta', 'spokane', 'grt']);
  });

  it('keeps the recorder shard as it was', () => {
    expect(LIVE_ARCHIVE_SHARDS.find(s => s.id === 'live-v2')).toEqual({ id: 'live-v2', positionSlugs: [], tripSlugs: [], v2Slugs: RECORDER, recording: true });
  });
});

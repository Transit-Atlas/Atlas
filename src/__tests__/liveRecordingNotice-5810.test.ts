import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { liveNoAgencyAnalysis, liveRouteEmptyNotice } from '../../shared/noticeCopy';
import { liveRecordingDays } from '../../shared/liveRecorderFeeds';
import { LIVE_MIN_DAYS_TO_SHOW } from '../../shared/rules/live';

// CIV-5810: an agency Live records but without enough good days yet (MiWay) says it is recording, never that Live
// doesn't cover it; Editorial's line, its day count from LIVE_MIN_DAYS_TO_SHOW. The Live report page and the Live map
// both use liveRecordingDays, so the two can't disagree.
const recording = `Live is recording MiWay. Its figures show once a week has ${LIVE_MIN_DAYS_TO_SHOW} days of good recordings.`;

describe('CIV-5810 Live lines for a recorded agency without enough days', () => {
  it('MiWay is recorded, so the report page and the Live map say Live is recording it', () => {
    expect(liveRecordingDays('miway')).toBe(LIVE_MIN_DAYS_TO_SHOW);
    expect(liveNoAgencyAnalysis('MiWay', liveRecordingDays('miway'))).toBe(recording);
    expect(liveRouteEmptyNotice('MiWay', '109', false, [], false, liveRecordingDays('miway'))).toBe(recording);
  });

  it('an agency Live does not record still says Live does not cover it', () => {
    expect(liveRecordingDays('no-such-agency')).toBeNull();
    expect(liveNoAgencyAnalysis('MiWay', liveRecordingDays('no-such-agency'))).toBe('Live doesn’t cover any MiWay routes.');
    expect(liveRouteEmptyNotice('MiWay', '109', false, [], false, null)).toBe('Live doesn’t cover any MiWay routes.');
  });

  it('every call site that can say "doesn’t cover any" passes liveRecordingDays', () => {
    const page = readFileSync('src/apps/live/LiveAgencyPage.tsx', 'utf8');
    expect(page.match(/liveNoAgencyAnalysis\(/g)).toHaveLength(2);
    expect(page.match(/liveNoAgencyAnalysis\([^)]*liveRecordingDays\(agency\)\)/g)).toHaveLength(2);
    const map = readFileSync('src/apps/live/liveVehicles/useSelectedRouteNotes.ts', 'utf8');
    expect(map).toMatch(/liveRouteEmptyNotice\(agencyName, routeShortName, false, followed, false, liveRecordingDays\(slug\)\)/);
  });
});

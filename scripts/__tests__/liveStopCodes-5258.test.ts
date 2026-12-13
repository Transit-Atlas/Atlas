/** CIV-5258 (Atlas-Internal#1615): only the TTC's Live timetable gives the map's stop IDs as stop_code. */
import { describe, expect, it } from 'vitest';
import { loadLiveAgencyConfig } from '../live/live-agency-config';

describe('Live timetable stop codes (CIV-5258)', () => {
  it('only the TTC reads stop codes: Hamilton\'s stop_code is its sign number, not the map\'s ID', () => {
    expect(loadLiveAgencyConfig('ttc').timetableStopCodes).toBe(true);
    for (const slug of ['hamilton', 'kingston', 'mbta']) expect(loadLiveAgencyConfig(slug).timetableStopCodes).toBe(false);
  });

});

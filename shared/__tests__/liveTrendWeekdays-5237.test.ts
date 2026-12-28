import { describe, expect, it } from 'vitest';
import { stopBunching } from '../bunching';
import { LIVE_PERIOD_KEYS, DAYTIME_PERIOD_KEYS } from '../rules/periods';
import { RELIABILITY_BANDS } from '../liveReliability';

// CIV-5237 (Ryan, "1"): the scheduled gap beside the recorded one, weekdays only and Late (the week-by-week trend: liveTrendWeeks-6241).
describe('CIV-5237: Live scheduled gap and Late', () => {
  it('gives the timetable\'s typical gap beside the recorded one', () => {
    const s = stopBunching('s', [{ actualGaps: [240, 300, 600], scheduledGaps: [300, 300, 360] }, { actualGaps: [], scheduledGaps: [900] }]);
    expect(s.medianGapSec).toBe(300);
    expect(s.scheduledMedianGapSec).toBe(300);
  });
  it('adds Late and Overnight to the periods the weekly figures and the MCP cover, after the daytime four (CIV-5478)', () => {
    expect(LIVE_PERIOD_KEYS).toEqual([...DAYTIME_PERIOD_KEYS, 'late', 'overnight']);
    expect(RELIABILITY_BANDS).toEqual(['all', ...LIVE_PERIOD_KEYS]);
  });
});

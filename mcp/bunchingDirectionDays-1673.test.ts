import { describe, expect, it } from 'vitest';
import { byDirectionDaysOf, lateStopsDaysOf } from './liveTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-5362 (Atlas-Internal#1673): route_bunching's byDirection rows named no week; they count every good recorded day.
describe('route_bunching byDirection names its days (CIV-5362)', () => {
  it('stamps the recorded days where any part of the day has direction rows', () => {
    const out = byDirectionDaysOf({ 'PM peak': { byDirection: [{}] }, Midday: { byDirection: [] } }, ['2026-12-12', '2026-11-29', '2026-12-05']);
    expect(out).toEqual({ byDirectionDays: { from: '2026-11-29', to: '2026-12-12', days: 3 }, byDirectionDaysNote: MCP_ANSWER_NOTES.byDirectionDays });
  });
  it('says nothing where no part has direction rows, or no days are recorded', () => {
    expect(byDirectionDaysOf({ Midday: { byDirection: [] } }, ['2026-12-01'])).toEqual({});
    expect(byDirectionDaysOf({ Midday: { byDirection: [{}] } }, [])).toEqual({});
  });
  it('late stops keep the same days stamp', () => {
    expect(lateStopsDaysOf({ Evening: { lateStops: [{}] } }, ['2026-12-02', '2026-12-01']).lateStopsDays).toEqual({ from: '2026-12-01', to: '2026-12-02', days: 2 });
  });
});

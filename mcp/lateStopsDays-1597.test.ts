/**
 * Transit-Atlas/Atlas-Internal#1597 (CIV-5166): route_reliability's late stops (TTC 501 evening: 684 departures at Jarvis) are
 * counted over every good recorded day of both weeks, the route's late.departures (574) over this week alone. The answer says
 * which days the stops count.
 */
import { describe, expect, it } from 'vitest';
import { lateStopsDaysOf } from './liveTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe("late stops name the days they count (#1597)", () => {
  it('gives the first and last good day and how many, with the note, where a part of the day lists late stops', () => {
    const out = lateStopsDaysOf({ Evening: { lateStops: [{}] }, Midday: { lateStops: [] } }, ['2026-12-10', '2026-11-28', '2026-12-01']);
    expect(out).toEqual({ lateStopsDays: { from: '2026-11-28', to: '2026-12-10', days: 3 }, lateStopsDaysNote: MCP_ANSWER_NOTES.lateStopsDays });
  });
  it('adds nothing with no late stops or no dates', () => {
    expect(lateStopsDaysOf({ Evening: { lateStops: [] } }, ['2026-12-10'])).toEqual({});
    expect(lateStopsDaysOf({ Evening: { lateStops: [{}] } }, [])).toEqual({});
  });
});

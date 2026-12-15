import { describe, expect, it } from 'vitest';
import { bunchingNoGapsNote, withThinStops } from './liveTools';
import { measuredStop } from '../shared/liveReliability';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { periodWithHours } from '../shared/config';

// CIV-5923 (Atlas-Internal#1792): Kingston 2's Evening bunching gave null weeks and listed its first three stops as the
// worst, each with 0 departures, with no reason, beside route_reliability's 39 evening trips.
describe('route_bunching says why a part of the day has no figure (CIV-5923)', () => {
  const zero = { name: 'A', departures: 0 }, some = { name: 'B', departures: 40 };

  it('never lists a stop with no gap counted as a worst stop', () => {
    expect(withThinStops([{ worstStops: [zero, some] }]).byDirection[0].worstStops.map(s => s.name)).toEqual(['B']);
    expect(measuredStop({ n: 0 })).toBe(false);
    expect(measuredStop({ n: 3 })).toBe(true);
  });

  it('a part of the day with no weeks and no measured stop says why', () => {
    const note = bunchingNoGapsNote('evening', { thisWeek: null, lastWeek: null, byDirection: [{ worstStops: [zero] }] }).noGapsNote;
    expect(note).toBe(MCP_ANSWER_NOTES.bunchingNoGaps(periodWithHours('evening')));
  });

  it('a part of the day with a figure gets no note', () => {
    expect(bunchingNoGapsNote('evening', { thisWeek: { badShare: 0.2 }, lastWeek: null, byDirection: [{ worstStops: [some] }] })).toEqual({});
  });
});

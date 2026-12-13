/**
 * CIV-5442 (Atlas-Internal#1693): TTC 510's worst-bunching stops rested on 4 to 11 departures and none was flagged. A worst stop
 * counting fewer than LIVE_MIN_SAMPLE departures (Live's minimum before it states a stop's figure) is marked thin.
 */
import { describe, expect, it } from 'vitest';
import { withThinStops } from './liveTools';
import { thinEvidence } from '../shared/liveReliability';
import { LIVE_MIN_SAMPLE } from '../shared/rules/live';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe("route_bunching flags a worst stop on thin evidence (CIV-5442)", () => {
  it('reads the one minimum', () => {
    expect(thinEvidence(LIVE_MIN_SAMPLE - 1)).toBe(true);
    expect(thinEvidence(LIVE_MIN_SAMPLE)).toBe(false);
    expect(thinEvidence(null)).toBe(false);
  });
  it('marks the stops under it and adds the note', () => {
    const out = withThinStops([{ direction: 'Eastbound', worstStops: [{ name: 'Spadina at Nassau', departures: 4 }, { name: 'Spadina at College', departures: 120 }] }]);
    expect(out.byDirection[0].worstStops.map(s => 'thin' in s)).toEqual([true, false]);
    expect(out.thinStopsNote).toBe(MCP_ANSWER_NOTES.bunchingThinStops);
  });
  it('says nothing where every stop clears the minimum', () => {
    const out = withThinStops([{ worstStops: [{ departures: 45 }] }]);
    expect(out.thinStopsNote).toBeUndefined();
    expect('thin' in out.byDirection[0].worstStops[0]).toBe(false);
  });
});

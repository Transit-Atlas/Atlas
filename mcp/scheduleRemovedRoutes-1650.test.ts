/**
 * Transit-Atlas/Atlas-Internal#1650 (CIV-5377): schedule_changes gives an added or removed route's trips that day, and
 * route_history says when a route it has no history for is one the comparison names (TTC 508, removed).
 */
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('removed routes in schedule_changes and route_history (#1650)', () => {
  it('names the comparison and its dates for a route History lacks', () => {
    const note = MCP_ANSWER_NOTES.historyRouteInComparison('508', 'removed', '2026-10-21', '2026-11-18');
    expect(note).toMatch(/route 508 as removed between 2026-10-21 and 2026-11-18/);
    expect(note).toMatch(/older schedule, not the newer one/);
    expect(MCP_ANSWER_NOTES.historyRouteInComparison('943', 'added', 'a', 'b')).toMatch(/newer schedule, not the older one/);
  });
  it('says which day an added or removed route\'s trips are read on', () => {
    expect(MCP_ANSWER_NOTES.changesAddedRemovedTrips).toMatch(/older day for a removed route/);
  });
});

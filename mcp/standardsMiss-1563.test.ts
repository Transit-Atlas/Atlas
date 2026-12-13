import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES as N } from './answerNotes';

// #1563 (CIV-5089): HSR 6's PM peak (every 20 typical, every 20 only until 6:18 PM) failed "every 30" by the map's filter,
// and answers read the period note as "typical wait decides" and called it a mistake.
describe('route_standards says when a period fails by the map\'s rule, not its typical wait (#1563)', () => {
  it('names the filter\'s own figure and says the period fails by the rule', () => {
    const why = N.routeStandardsMiss('PM peak (3–7 PM)', 30, 'every 20 min', 'every 20 min until 6:18 PM', true, 60);
    expect(why).toContain('every 20 min until 6:18 PM');
    expect(why).toContain('the filter keeps it only at every 60 min or better');
    expect(why).toContain("fails by the map's rule, not by its typical wait");
  });
  it('the period note says a passing typical wait can still fail when service thins partway', () => {
    expect(N.routeStandardsPeriods(30, 'PM peak (3–7 PM)', 'the clock span 6 AM–12 AM')).toContain('can still fail when its service runs less often for part of it');
  });
});

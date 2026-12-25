import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  it('gives each direction\'s schedule, so the long wait or early end is named (#2158: Hamilton 51, weekday evening)', () => {
    const schedule = 'Westbound: Every 15 min from 7 PM to 11 PM, with one 27 min gap; Eastbound: Every 15 min from 7 PM to 10:33 PM';
    const why = N.routeStandardsMiss('Evening', 15, 'every 15 min', 'every 15 min', true, 30, schedule);
    expect(why).toContain(schedule);
    expect(why).toContain('keeps the route only at every 30 min or better');
    expect(why).not.toContain('run longer (every 15 min)');
  });
  it('the period note says a passing typical wait can still fail when service thins partway', () => {
    expect(N.routeStandardsPeriods(30, 'PM peak (3–7 PM)', 'the clock span 6 AM–12 AM')).toContain('can still fail when its service runs less often for part of it');
  });
  it('a part of the day whose service stops or starts partway says so, never "no regular frequency (every N …)" (CIV-5967)', () => {
    const miss = (shown: string, every: number) => N.routeStandardsMiss('Evening', every, null, shown, false);
    expect(miss('every 15 min until 8:46 PM', 15)).toBe('Evening: every 15 min until 8:46 PM, then no regular service, so it does not meet every 15 min for the whole part of the day');
    expect(miss('every 20 min until 8:30 PM', 15)).toBe('Evening: every 20 min until 8:30 PM, then no regular service, not every 15 min or better');
    expect(miss('every 15 min from 8 PM', 15)).toBe('Evening: every 15 min from 8 PM, with no regular service before that, so it does not meet every 15 min for the whole part of the day');
    expect(miss('Irregular', 15)).toContain('no regular frequency (Irregular)');
  });
  it('no pinned answer calls a stated spacing no regular frequency (CIV-5967)', () => {
    const dir = join(import.meta.dirname, 'gate', 'pins');
    expect(readdirSync(dir).filter(f => readFileSync(join(dir, f), 'utf8').includes('no regular frequency (every'))).toEqual([]);
  });
});

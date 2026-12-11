import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { outsidePeriodsNote } from './tripTools';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { PERIOD_KEYS, PERIOD_MINUTES } from '../../shared/config';
import { clockTime } from '../../shared/timeText';

// CIV-4988 (#1543): Kingston 2's 4:42 AM trip counts in trip_time (32) but in no period, so the stop figure reads 31.
describe('trip_time names trips outside Atlas’s periods (CIV-4988)', () => {
  const first = PERIOD_MINUTES[PERIOD_KEYS[0]].start;
  it('names a trip before the AM peak, with the note from the shared copy', () => {
    const note = outsidePeriodsNote([{ start: 4 * 60 + 42 }, { start: first + 15 }]);
    expect(note).toEqual({ outsidePeriods: MCP_ANSWER_NOTES.tripsOutsidePeriods([clockTime(4 * 60 + 42)], clockTime(first), clockTime(first)) });
    expect(note.outsidePeriods).toContain('count 1 fewer');
  });
  it('adds nothing when every trip leaves inside the periods', () => {
    expect(outsidePeriodsNote([{ start: first }, { start: 23 * 60 }])).toEqual({});
  });
  it('the note’s words live only in the shared answer notes (guard)', () => {
    expect(readFileSync(new URL('./tripTools.ts', import.meta.url), 'utf8')).not.toMatch(/outside Atlas's periods/);
  });
});

import { describe, expect, it } from 'vitest';
import { cardLineThen } from './atlasData/figures';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-5924 (Atlas-Internal#1790): STM 1 weekday Midday read "every 4 min" beside a typical wait of 6; the card's line is
// "every 4 min until 9:17 AM, then every 6 min", so the 4 held for 17 of the 360 minutes. Accuracy first: shown is the whole line.
describe('shown keeps the card\'s whole line where the wait is slower in the same grade (CIV-5924)', () => {
  const dirs = [
    { direction: 'Northbound', lines: [{ value: 'every 4 min until 9:17 AM, then every 6 min' }] },
    { direction: 'Southbound', lines: [{ value: 'every 4 min until 9:47 AM, then every 6 min' }] },
  ];

  it('finds the line that reaches the wait after a faster start', () => {
    expect(cardLineThen(dirs, 6)).toEqual({ value: 'every 4 min until 9:17 AM, then every 6 min', direction: 'Northbound' });
  });

  it('no line ends at the wait: nothing replaces shown', () => {
    expect(cardLineThen(dirs, 8)).toBeNull();
    expect(cardLineThen([{ direction: null, lines: [{ value: 'every 6 min' }] }], 6)).toBeNull();
  });

  it('the meaning says the faster figure holds only part of the time', () => {
    const m = MCP_ANSWER_NOTES.shownWholeCardLine('Northbound', 'every 6 min');
    expect(m).toMatch(/whole line/);
    expect(m).toMatch(/never its first figure alone/);
    expect(m).toContain('every 6 min');
  });
});

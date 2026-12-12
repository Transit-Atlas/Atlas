import { describe, expect, it } from 'vitest';
import { frequencyChanges } from './atlasData';
import { pairFigures } from '../shared/studioFigureText';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-4800 (#1508, Ryan picked 1): Kingston 90A, weekday PM peak, 2026-09-23 against 2026-11-18. Studio showed "60 min until
// 5:17 PM", the MCP's schedule_changes "every 103 min". Both now give the route card's words, from one shared function.
describe('schedule_changes reads a part-period in the route card\'s words (CIV-4800, Kingston 90A)', () => {
  const before = { headway: { pmPeak: 103 }, trips: 6, first: 390, last: 1037, runMinutes: [25], edge: { pmPeak: { until: 1037, every: 60 } } };
  const file = { slug: 'kingston', before: { file: 'a', date: '20260923' }, after: { file: 'b', date: '20261118' }, day: 'Weekday', leftOut: [], unchanged: 0, lines: [],
    changes: [{ route: '90A', name: null, before, after: null, size: 'removed' }] } as never;

  it('gives the card\'s words, the same as Studio, and keeps the grade beside them', () => {
    const pm = frequencyChanges(file).find(c => c.period === 'PM peak')!;
    expect(pm.cardWords).toEqual(pairFigures(before as never, null, 'pmPeak'));
    expect(pm.cardWords!.before).toBe('every 60 min until 5:17 PM');
    expect(pm.before).toBe(103); // the map's grade stays, given as the second line
  });

  it('only where a side runs part of the period', () => {
    const plain = { slug: 'k', before: { file: 'a', date: '20260923' }, after: { file: 'b', date: '20261118' }, day: 'Weekday', leftOut: [], unchanged: 0, lines: [],
      changes: [{ route: '1', name: null, before: { headway: { pmPeak: 15 }, trips: 9, first: 360, last: 1300, runMinutes: [30] }, after: { headway: { pmPeak: 30 }, trips: 5, first: 360, last: 1300, runMinutes: [30] }, size: 'frequency' }] } as never;
    expect(frequencyChanges(plain).every(c => c.cardWords === null)).toBe(true);
    expect(MCP_ANSWER_NOTES.changesPartPeriod).toMatch(/route card/);
  });
});

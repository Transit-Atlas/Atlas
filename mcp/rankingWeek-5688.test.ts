import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestWeeks } from './liveData';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-5688 (Atlas-Internal#1771): the ranking read Dec 7-13 and single routes Dec 7-12 (TTC 171), Dec 7-11 (941 Express).
// Both stay: the ranking's week is the agency's combined week, and a route gives the days its own figures count (#1598).
describe('the Live ranking week (CIV-5688)', () => {
  const firstRoute = { thisWeek: { dates: ['2026-12-07', '2026-12-11'] }, lastWeek: { dates: ['2026-11-30', '2026-12-04'] } };
  it("the manifest's weeks are the agency's combined week, not the first ready route's", () => {
    const summary = { weekly: { thisWeek: { dates: ['2026-12-13', '2026-12-07', '2026-12-10'] }, lastWeek: { dates: ['2026-11-30', '2026-12-06'] } } } as never;
    expect(manifestWeeks(summary, firstRoute)).toEqual({ thisWeek: { from: '2026-12-07', to: '2026-12-13' }, lastWeek: { from: '2026-11-30', to: '2026-12-06' } });
  });
  it('falls back to the route\'s week only without an agency summary', () => {
    expect(manifestWeeks(null, firstRoute)).toEqual({ thisWeek: { from: '2026-12-07', to: '2026-12-11' }, lastWeek: { from: '2026-11-30', to: '2026-12-04' } });
    expect(manifestWeeks(null, null)).toEqual({ thisWeek: null, lastWeek: null });
  });
  it('the cloud build reads it, and the ranking says each route counts its own days', () => {
    const src = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');
    expect(src('releaseLivePrivate.ts')).toMatch(/\.\.\.manifestWeeks\(summary, /);
    expect(src('liveTools.ts')).toMatch(/\.\.\.liveWeeks\(live\.manifest\), weekNote: MCP_ANSWER_NOTES\.rankingWeek,/);
    expect(MCP_ANSWER_NOTES.rankingWeek).toMatch(/its own days/);
  });
});

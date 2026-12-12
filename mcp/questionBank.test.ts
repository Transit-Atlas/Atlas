import { describe, expect, it } from 'vitest';
import { activeQuestions, parseBank, QUESTION_ID, readBank, RETIRED_HEADING } from './questionBank';
import { drawRound } from './drawRound';
import { atlasInternalForTests } from '../scripts/lib/atlasInternal';

const MD = [
  '## Frequency and routes', '', '| ID | Question | Audience | A good answer must include |', '|---|---|---|---|',
  '| F1 | How often? | planner | Every 3. |', '| F2 | Christmas? | planner | No figure. |',
  '## Places and trips', '| ID | Question | Audience | A good answer must include |', '|---|---|---|---|',
  '| P1 | Near Bloor? | planner | Line 2. |',
  `## ${RETIRED_HEADING}`, '| ID | Question | Audience | A good answer must include | Retired | Why |', '|---|---|---|---|---|---|',
  '| F9 | Old one? | planner | Gone. | 2026-12-06 | the tool changed |',
].join('\n');

describe('question bank (CIV-3199)', () => {
  it('reads each row with its group, and retired rows with the date and why', () => {
    const bank = parseBank(MD);
    expect(bank.map(q => q.id)).toEqual(['F1', 'F2', 'P1', 'F9']);
    expect(bank[2]).toMatchObject({ group: 'Places and trips', question: 'Near Bloor?', retired: null });
    expect(bank[3].retired).toEqual({ date: '2026-12-06', why: 'the tool changed' });
    expect(activeQuestions(bank).map(q => q.id)).toEqual(['F1', 'F2', 'P1']);
  });

  it.runIf(atlasInternalForTests('the real question bank'))('the real bank has unique IDs, a question and a good answer on every row, and a date and why on every retired one', () => {
    const bank = readBank();
    expect(bank.length).toBeGreaterThan(100);
    expect(new Set(bank.map(q => q.id)).size).toBe(bank.length);
    for (const q of bank) {
      expect(q.id).toMatch(QUESTION_ID);
      expect(q.question, q.id).not.toBe('');
      expect(q.mustInclude, q.id).not.toBe('');
      if (q.retired) { expect(q.retired.date, q.id).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(q.retired.why, q.id).not.toBe(''); }
    }
  });
});

describe('drawing a round (CIV-3199)', () => {
  const bank = parseBank(MD);
  it('never draws a retired question or one already graded on this version', () => {
    const ids = drawRound(bank, { n: 10, gradedThisVersion: new Set(['F1']), timesAsked: new Map(), seed: 1 });
    expect(ids.sort()).toEqual(['F2', 'P1']);
  });
  it('gives every group a turn before any gets two, least asked first', () => {
    const ids = drawRound(bank, { n: 2, gradedThisVersion: new Set(), timesAsked: new Map([['F2', 3]]), seed: 7 });
    expect(ids.sort()).toEqual(['F1', 'P1']);
  });
  it('gives the same round for the same seed', () => {
    const o = { n: 3, gradedThisVersion: new Set<string>(), timesAsked: new Map<string, number>(), seed: 42 };
    expect(drawRound(bank, o)).toEqual(drawRound(bank, o));
  });
});

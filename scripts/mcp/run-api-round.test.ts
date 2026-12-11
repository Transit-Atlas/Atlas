import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cacheRate, costUsd, TOOL_RESULT_CHARS } from './run-api-round';
import questions from './rounds/civ-4963-questions.json';

describe('CIV-4963 API round', () => {
  it('prices a model by kind of token', () => {
    const t = { input: 1_000_000, output: 1_000_000, cache_read: 1_000_000, cache_write: 1_000_000 };
    expect(costUsd('claude-haiku-5-5', t)).toBeCloseTo(0.10 + 0.50 + 0.01 + 0.125);
    expect(costUsd('claude-sonnet-5-5', t)).toBeCloseTo(2 + 10 + 0.10 + 2.5);
    expect(costUsd('claude-opus-5-5', t)).toBeCloseTo(4 + 20 + 0.20 + 5);
  });
  it('cache rate is cache reads over all prompt tokens', () => {
    expect(cacheRate({ input: 100, output: 5, cache_read: 800, cache_write: 100 })).toBeCloseTo(0.8);
    expect(cacheRate({ input: 0, output: 0, cache_read: 0, cache_write: 0 })).toBe(0);
  });
  it('keeps each tool result up to the graders\' 20k-character limit (CIV-5141)', () => {
    expect(TOOL_RESULT_CHARS).toBeGreaterThanOrEqual(20000);
    const src = readFileSync(join(import.meta.dirname, 'run-api-round.ts'), 'utf8');
    expect(src).toMatch(/text\.slice\(0, TOOL_RESULT_CHARS\)/);
    expect(src).not.toMatch(/text\.slice\(0, \d+\)/);
  });
  it('question set has unique ids, the 17 fixed ones and N1-N15 with grader lines', () => {
    const ids = questions.map(q => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['L10', 'SF7', 'P7', 'FC6', 'C6', 'L5', 'LL4', 'SP9', 'M7', 'L8', 'L9', 'AG3', 'AG6', 'AG7', 'AG11', 'AG13', 'AG28']) expect(ids).toContain(id);
    for (let i = 1; i <= 15; i++) { const q = questions.find(x => x.id === `N${i}`) as { mustInclude?: string; mustNot?: string } | undefined; expect(q?.mustInclude || q?.mustNot).toBeTruthy(); }
  });
});

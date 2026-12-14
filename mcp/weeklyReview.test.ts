import { describe, expect, it } from 'vitest';
import { callSummary, groupQuestions, reviewSheet, type LoggedCall } from './weeklyReview';

const call = (id: number, at: string, over: Partial<LoggedCall> = {}): LoggedCall => ({ id, at, tool: 'route_frequency', args: '{"agency":"TTC"}', question: null, ok: 1, result: 'every 5', ms: 10, ...over });

describe('weekly pilot review (CIV-1853)', () => {
  it('groups calls by question ID, then by question text, and keeps calls with neither apart', () => {
    const groups = groupQuestions('Tester', [
      call(3, '2026-11-20T10:02:00Z', { question_id: 'q1', question: 'How often does the 504 run?' }),
      call(1, '2026-11-20T10:00:00Z', { question_id: 'q1' }),
      call(4, '2026-11-20T11:00:00Z', { question: 'Which routes serve Union?' }),
      call(5, '2026-11-20T11:01:00Z', { question: 'Which routes serve Union? ' }),
      call(6, '2026-11-20T12:00:00Z'),
      call(7, '2026-11-20T12:01:00Z'),
    ]);
    expect(groups.map(g => g.calls.map(c => c.id))).toEqual([[1, 3], [4, 5], [6], [7]]);
    expect(groups[0].question).toBe('How often does the 504 run?');
    expect(groups[0].firstAt).toBe('2026-11-20T10:00:00Z');
  });
  it('splits a question ID repeated on another day into its own question (#1709)', () => {
    const groups = groupQuestions('Tester', [
      call(1, '2026-11-20T10:00:00Z', { question_id: 'k3m9x2qa', question: 'How often does the 504 run?' }),
      call(2, '2026-11-20T10:01:00Z', { question_id: 'k3m9x2qa', question: 'How often does the 504 run at night?' }),
      call(3, '2026-11-21T09:00:00Z', { question_id: 'k3m9x2qa', question: 'Which routes serve Union?' }),
    ]);
    expect(groups.map(g => g.calls.map(c => c.id))).toEqual([[1, 2], [3]]);
  });

  it('writes one section per question, oldest first, with each call and failed calls marked', () => {
    const sheet = reviewSheet([
      { tester: 'B', question: 'Second', firstAt: '2026-11-21T09:00:00Z', calls: [call(2, '2026-11-21T09:00:00Z', { ok: 0, result: 'Unknown route' })] },
      { tester: 'A', question: 'First', firstAt: '2026-11-20T09:00:00Z', calls: [call(1, '2026-11-20T09:00:00Z')] },
    ], '2026-11-15T00:00:00Z');
    expect(sheet.indexOf('## 1. First')).toBeLessThan(sheet.indexOf('## 2. Second'));
    expect(sheet).toContain('(failed)');
    expect(sheet).toContain('From the pilot log');
    expect(reviewSheet([], '2026-11-15T00:00:00Z')).toContain('No questions this week.');
  });
});

describe('weekly review reads release, client and latency (CIV-5465)', () => {
  const calls = [
    call(1, '2026-12-14T10:00:00Z', { release_id: 'r2', client_name: 'claude-ai', client_version: '1.0', ms: 100, cold: 1, result_chars: 900 }),
    call(2, '2026-12-14T10:01:00Z', { release_id: 'r2', client_name: 'claude-ai', client_version: '1.0', ms: 300, ok: 0, bad_input: 1 }),
    call(3, '2026-12-14T10:02:00Z', { release_id: 'r1', ms: 50, ok: 0 }),
  ];
  it('sums calls, failures, bad input, answer times and cold starts by release and by client', () => {
    const lines = callSummary(calls);
    expect(lines).toContain('| r2 | 2 | 1 | 1 | 300 | 300 | 1 |');
    expect(lines).toContain('| r1 | 1 | 1 | 0 | 50 | 50 | 0 |');
    expect(lines).toContain('| claude-ai 1.0 | 2 | 1 | 1 | 300 | 300 | 1 |');
    expect(lines).toContain('| (unknown client) | 1 | 1 | 0 | 50 | 50 | 0 |');
    expect(callSummary([])).toEqual([]);
  });
  it('names each call\'s release, client, time and size, and a failure on bad input', () => {
    const sheet = reviewSheet([{ tester: 'A', question: 'Q', firstAt: calls[0].at, calls }], '2026-12-07T00:00:00Z');
    expect(sheet).toContain('(r2, claude-ai 1.0, 100 ms, cold start, 900 characters)');
    expect(sheet).toContain('(failed: bad input)');
    expect(sheet.indexOf('## Calls this week')).toBeLessThan(sheet.indexOf('## 1. Q'));
  });
});

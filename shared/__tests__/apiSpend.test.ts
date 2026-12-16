import { describe, expect, it } from 'vitest';
import { apiSpendFigure, parseSpendLines, spendFileName, spendMonthOf, type SpendRecord } from '../apiSpend';
import { usdText } from '../numberText';

const line = (over: Record<string, unknown> = {}) => JSON.stringify({
  date: '2026-12-10', job: 'data-watch', model: 'claude-haiku-5-5',
  inputTokens: 100, outputTokens: 20, cacheReadTokens: 50, cacheWriteTokens: 10, costUsd: 0.01,
  runUrl: 'https://example.test/runs/1', ...over,
});

describe('API spend records', () => {
  it('parses lines, skips malformed ones and unknown jobs, and defaults a missing run link', () => {
    const records = parseSpendLines([
      line(),
      line({ date: '2026-12-11', job: 'feed-watch', model: 'claude-sonnet-5-5', costUsd: 0.02, runUrl: undefined }),
      'not json',
      line({ date: '10 Dec 2026' }),
      line({ job: 'someone-else' }),
      '',
    ].join('\n'));
    expect(records).toHaveLength(2);
    expect(records[1]).toMatchObject({ job: 'feed-watch', runUrl: null });
    expect(spendMonthOf('2026-12-10')).toBe('2026-12');
    expect(spendFileName('2026-12-10')).toBe('2026-12.jsonl');
  });

  it('totals by month and by job, with the first day recorded', () => {
    const records: SpendRecord[] = [
      ...parseSpendLines(line()),
      ...parseSpendLines(line({ date: '2026-12-11', job: 'feed-watch', model: 'claude-sonnet-5-5', costUsd: 0.02, inputTokens: 200 })),
      ...parseSpendLines(line({ date: '2027-01-02', costUsd: 0.03 })),
    ];
    expect(apiSpendFigure(records)).toEqual({
      totalUsd: 0.06,
      firstDate: '2026-12-10',
      byMonth: [
        { month: '2026-12', costUsd: 0.03, inputTokens: 300, cacheReadTokens: 100, cacheWriteTokens: 20, outputTokens: 40 },
        { month: '2027-01', costUsd: 0.03, inputTokens: 100, cacheReadTokens: 50, cacheWriteTokens: 10, outputTokens: 20 },
      ],
      byJob: [
        { job: 'data-watch', costUsd: 0.04, inputTokens: 200, cacheReadTokens: 100, cacheWriteTokens: 20, outputTokens: 40 },
        { job: 'feed-watch', costUsd: 0.02, inputTokens: 200, cacheReadTokens: 50, cacheWriteTokens: 10, outputTokens: 20 },
      ],
    });
    expect(apiSpendFigure([])).toBeNull();
  });

  it('writes dollars with cents', () => {
    expect(usdText(0)).toBe('$0.00');
    expect(usdText(12.5)).toBe('$12.50');
    expect(usdText(1234.567)).toBe('$1,234.57');
  });
});

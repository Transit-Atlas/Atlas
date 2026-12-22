import { describe, expect, it } from 'vitest';
import { apiSpendFigure, isSpendDay, parseSpendLines, spendDayOfYmd, spendFileName, spendMonthOf, type SpendRecord } from '../apiSpend';
import { usdShortText, usdText } from '../numberText';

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

  it('turns a YYYYMMDD day into the record\'s YYYY-MM-DD and leaves other days alone (CIV-6389)', () => {
    expect(spendDayOfYmd('20261221')).toBe('2026-12-21');
    expect(spendDayOfYmd('2026-12-21')).toBe('2026-12-21');
    expect(isSpendDay('20261221')).toBe(false);
    expect(isSpendDay(spendDayOfYmd('20261221'))).toBe(true);
  });
  it('a tile figure stays short enough to set as large as a count (CIV-6105)', () => {
    expect(usdShortText(0.37)).toBe('$0.37');
    expect(usdShortText(99.99)).toBe('$99.99');
    expect(usdShortText(1234.56)).toBe('$1,235');
    expect(usdShortText(123456)).toBe('$123,456');
  });
  it('totals the spend, with the first day recorded', () => {
    const records: SpendRecord[] = [
      ...parseSpendLines(line()),
      ...parseSpendLines(line({ date: '2026-12-11', job: 'feed-watch', model: 'claude-sonnet-5-5', costUsd: 0.02, inputTokens: 200 })),
      ...parseSpendLines(line({ date: '2027-01-02', costUsd: 0.03 })),
    ];
    expect(apiSpendFigure(records)).toEqual({ totalUsd: 0.06, firstDate: '2026-12-10', byDay: { '2026-12-10': 0.01, '2026-12-11': 0.02, '2027-01-02': 0.03 } });
    expect(apiSpendFigure([])).toBeNull();
  });

  it('writes dollars with cents', () => {
    expect(usdText(0)).toBe('$0.00');
    expect(usdText(12.5)).toBe('$12.50');
    expect(usdText(1234.567)).toBe('$1,234.57');
  });
});

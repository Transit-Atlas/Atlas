import { describe, expect, it } from 'vitest';
import { MODEL as TRIAGE_MODEL } from '../agents/bug-triage';
import { MODEL as WATCH_MODEL } from '../agents/feed-watch/feed-watch';
import { costOf } from '../agents/lib/claude';
import { MODEL, PRICE_USD } from '../audit/expired-feed-links/config';

// CIV-5659: the expired-feed-link finder's model and token prices, and the two agents' model names, come from the
// agents' PRICES instead of being typed again. The literals below are the old hand-typed values.

describe('CIV-5659: model names and prices read from PRICES', () => {
  it('keeps the same model names', () => {
    expect(MODEL).toBe('claude-sonnet-5-5');
    expect(TRIAGE_MODEL).toBe('claude-sonnet-5-5');
    expect(WATCH_MODEL).toBe('claude-sonnet-5-5');
  });
  it('keeps the same expired-feed-link prices', () => {
    expect(PRICE_USD).toEqual({ inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.1, cacheWritePerMTok: 2.5, perSearch: 0.01 });
  });
  it('costOf still bills cache writes at 1.25x input', () => {
    const u = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 } as never;
    expect(costOf('claude-sonnet-5-5', u)).toBeCloseTo(2 + 2.5 + 0.1 + 10, 10);
    expect(costOf('unknown', u)).toBeCloseTo(4 + 5 + 0.2 + 20, 10);
  });
});

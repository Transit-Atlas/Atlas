import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordSpend, runUrlFromEnv, spendRecordsFromResults, type SpendResultLike } from '../spend';

let dir = '';
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

const result = (over: Partial<SpendResultLike> = {}): SpendResultLike => ({
  servedBy: 'claude-sonnet-5-5',
  usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 50, cacheWriteTokens: 10 },
  costUsd: 0.01,
  ...over,
});

describe('recordSpend', () => {
  it('groups a run\'s calls by serving model into one line each', () => {
    const records = spendRecordsFromResults('feed-watch', [
      result(),
      result({ costUsd: 0.02 }),
      result({ servedBy: 'claude-opus-5-5', usage: { inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, costUsd: 0.5 }),
    ], { date: '2026-12-10', runUrl: 'https://example.test/runs/1' });
    expect(records).toEqual([
      { date: '2026-12-10', job: 'feed-watch', model: 'claude-sonnet-5-5', inputTokens: 200, outputTokens: 40, cacheReadTokens: 100, cacheWriteTokens: 20, costUsd: 0.03, runUrl: 'https://example.test/runs/1' },
      { date: '2026-12-10', job: 'feed-watch', model: 'claude-opus-5-5', inputTokens: 5, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.5, runUrl: 'https://example.test/runs/1' },
    ]);
  });

  it('appends the lines to the spend file', () => {
    dir = mkdtempSync(join(tmpdir(), 'api-spend-'));
    const file = join(dir, 'out/api-spend.jsonl');
    expect(recordSpend('bug-triage', [result()], { date: '2026-12-10', runUrl: null, file })).toBe(true);
    const lines = readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    expect(lines).toEqual([expect.objectContaining({ job: 'bug-triage', model: 'claude-sonnet-5-5', costUsd: 0.01 })]);
  });

  it('warns and does not throw when the file cannot be written', () => {
    dir = mkdtempSync(join(tmpdir(), 'api-spend-'));
    const blocked = join(dir, 'blocked');
    mkdirSync(blocked);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(recordSpend('bug-triage', [result()], { date: '2026-12-10', runUrl: null, file: blocked })).toBe(false);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('::warning::API spend was not recorded'));
    } finally { warn.mockRestore(); }
  });

  it('builds the run link only inside Actions', () => {
    expect(runUrlFromEnv({ GITHUB_RUN_ID: '7', GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'o/r' }))
      .toBe('https://github.com/o/r/actions/runs/7');
    expect(runUrlFromEnv({})).toBeNull();
  });
});

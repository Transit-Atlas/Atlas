import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readApiSpend, readBuildStats } from '../build-stats';

let home = '';
afterEach(() => { if (home) rmSync(home, { recursive: true, force: true }); home = ''; });

const spendLine = (date: string, job: string, costUsd: number) => JSON.stringify({
  date, job, model: 'claude-sonnet-5-5', inputTokens: 100, outputTokens: 20,
  cacheReadTokens: 0, cacheWriteTokens: 0, costUsd, runUrl: null,
});

describe('Build stats API spend', () => {
  it('totals the recorded lines, with the first recorded day', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-spend-'));
    const base = join(home, 'Developer/Code/Platforms/Atlas-Internal/records/api-spend');
    mkdirSync(base, { recursive: true });
    writeFileSync(join(base, '2026-12.jsonl'), [spendLine('2026-12-10', 'data-watch', 0.01), spendLine('2026-12-11', 'mcp-bank', 0.02)].join('\n') + '\n');
    writeFileSync(join(base, '2027-01.jsonl'), spendLine('2027-01-02', 'data-watch', 0.03) + '\n');

    expect(readApiSpend(home)).toEqual({ totalUsd: 0.06, firstDate: '2026-12-10' });
    const stats = await readBuildStats(home, join(home, 'ledger.json'), () => []);
    expect(stats.apiSpend).toEqual({ totalUsd: 0.06, firstDate: '2026-12-10' });
  });

  it('reads the checkout ATLAS_INTERNAL_DIR names when no home is given', () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-spend-'));
    const base = join(home, 'internal/records/api-spend');
    mkdirSync(base, { recursive: true });
    writeFileSync(join(base, '2026-12.jsonl'), spendLine('2026-12-10', 'data-watch', 0.01) + '\n');
    const saved = process.env.ATLAS_INTERNAL_DIR;
    process.env.ATLAS_INTERNAL_DIR = join(home, 'internal');
    try {
      expect(readApiSpend()).toEqual({ totalUsd: 0.01, firstDate: '2026-12-10' });
    } finally {
      if (saved === undefined) delete process.env.ATLAS_INTERNAL_DIR;
      else process.env.ATLAS_INTERNAL_DIR = saved;
    }
  });

  it('has no figure until a run is recorded, and the page shows the card only then', async () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-spend-'));
    expect(readApiSpend(home)).toBeNull();
    const stats = await readBuildStats(home, join(home, 'ledger.json'), () => []);
    expect(stats.apiSpend).toBeNull();

    const page = readFileSync(join(import.meta.dirname, '../../src/pages/BuildStatsPage.tsx'), 'utf8');
    expect(page).toContain('data.apiSpend ?');
    expect(page).toContain('C.apiSpendSince');
    expect(page).not.toContain('key="spend" name={C.apiSpend} value={MISSING_VALUE}');
  });
});

import { execFileSync } from 'node:child_process';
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

    expect(readApiSpend(home)).toMatchObject({ totalUsd: 0.06, firstDate: '2026-12-10' });
    const stats = await readBuildStats(home, join(home, 'ledger.json'), () => []);
    expect(stats.apiSpend).toMatchObject({ totalUsd: 0.06, firstDate: '2026-12-10' });
  });

  it('reads local files by default and origin/main only when fetching (the daily job)', () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-spend-'));
    const git = (dir: string, ...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
    const origin = join(home, 'origin.git');
    execFileSync('git', ['init', '--bare', '-b', 'main', origin], { stdio: 'ignore' });
    const seed = join(home, 'seed');
    execFileSync('git', ['clone', '--quiet', origin, seed], { stdio: 'ignore' });
    git(seed, 'config', 'user.email', 'test@example.com');
    git(seed, 'config', 'user.name', 'Test');
    git(seed, 'config', 'commit.gpgsign', 'false');
    mkdirSync(join(seed, 'records/api-spend'), { recursive: true });
    writeFileSync(join(seed, 'records/api-spend/2026-12.jsonl'), spendLine('2026-12-10', 'data-watch', 0.99) + '\n');
    git(seed, 'add', 'records/api-spend');
    git(seed, 'commit', '--quiet', '-m', 'spend');
    git(seed, 'push', '--quiet', 'origin', 'main');

    const base = join(home, 'Developer/Code/Platforms/Atlas-Internal');
    mkdirSync(join(home, 'Developer/Code/Platforms'), { recursive: true });
    execFileSync('git', ['clone', '--quiet', origin, base], { stdio: 'ignore' });
    // The working copy differs from origin/main: a local read sees the working file, a fetching read sees origin.
    writeFileSync(join(base, 'records/api-spend/2026-12.jsonl'), spendLine('2026-12-10', 'data-watch', 0.01) + '\n');

    expect(readApiSpend(home)).toMatchObject({ totalUsd: 0.01, firstDate: '2026-12-10' });
    expect(readApiSpend(home, base, true)).toMatchObject({ totalUsd: 0.99, firstDate: '2026-12-10' });
  });

  it('reads the checkout ATLAS_INTERNAL_DIR names when no home is given', () => {
    home = mkdtempSync(join(tmpdir(), 'build-stats-spend-'));
    const base = join(home, 'internal/records/api-spend');
    mkdirSync(base, { recursive: true });
    writeFileSync(join(base, '2026-12.jsonl'), spendLine('2026-12-10', 'data-watch', 0.01) + '\n');
    const saved = process.env.ATLAS_INTERNAL_DIR;
    process.env.ATLAS_INTERNAL_DIR = join(home, 'internal');
    try {
      expect(readApiSpend()).toMatchObject({ totalUsd: 0.01, firstDate: '2026-12-10' });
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
    expect(page).toContain('...(data.apiSpend ? [<FigureTile key="apiSpend" name={C.apiSpend}');
    expect(page).toContain('usdText(data.apiSpend.totalUsd)');
    expect(page).toContain('hint={C.apiSpendHint(');
    // CIV-6105 round 3: no line of its own (its neighbours have none), and a figure as large as theirs.
    expect(page).not.toMatch(/key="apiSpend"[^\n]*note=/);
    expect(page).toContain('value={usdShortText(data.apiSpend.totalUsd)}');
    // Inside the FigureTiles top group with the other figures, not its own tile above Overview (CIV-6117 on main).
    expect(page).not.toContain('<dl className="m-0 grid"><FigureTile name={C.apiSpend}');
    expect(page.indexOf('name={C.apiSpend}')).toBeGreaterThan(page.indexOf('key="commits"'));
  });
});

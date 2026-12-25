/** CIV-7359: the daily feed check starts nothing on December 25, 26 and 27, 2026, and is back to normal on December 28. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { feedCheckPaused } from '../feedCheckHoliday';
import { pipelineRunDateYmd } from '../pipelineTimeZone';

// No agency to peek, so nothing is downloaded: the log says which way the day went.
function runCheck(todayYmd: string): { log: string; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'civ-7359-'));
  try {
    const index = join(dir, 'index.json');
    const output = join(dir, 'output');
    writeFileSync(index, JSON.stringify({ agencies: [] }));
    const log = execFileSync('sh', ['-c', 'npx tsx scripts/audit/check-expiring-feeds.ts --today "$1" --days 7 --index "$2" --github-output "$3" 2>&1', 'sh', todayYmd, index, output], { encoding: 'utf8' });
    return { log, output: readFileSync(output, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('CIV-7359: the daily feed check over the 2026 holiday week', () => {
  it.each(['20261225', '20261226', '20261227'])('%s starts nothing, and says so in the log', today => {
    const { log, output } = runCheck(today);
    expect(log).toContain(`${today}: the daily feed check starts nothing today`);
    expect(log).not.toContain('Peeking');
    expect(output).toBe('slugs=\npaused=true\n');
  }, 60_000);

  it.each(['20261224', '20261228'])('%s looks 7 days ahead as usual', today => {
    const { log, output } = runCheck(today);
    expect(log).toContain('Peeking 0 agencies ending within 7 days');
    expect(output).toBe('slugs=\n');
  }, 60_000);

  it('goes by the date in Toronto', () => {
    expect(feedCheckPaused(pipelineRunDateYmd(new Date('2026-12-25T04:59:00Z')))).toBe(false);
    expect(feedCheckPaused(pipelineRunDateYmd(new Date('2026-12-25T14:05:00Z')))).toBe(true);
    expect(feedCheckPaused(pipelineRunDateYmd(new Date('2026-12-28T04:59:00Z')))).toBe(true);
    expect(feedCheckPaused(pipelineRunDateYmd(new Date('2026-12-28T14:05:00Z')))).toBe(false);
  });

  it('holds the agencies whose paused lines resume too', () => {
    const step = readFileSync('.github/workflows/daily-feed-check.yml', 'utf8').split('- name: Refresh only the newer agencies')[1];
    expect(step.split('\n')[1]).toContain("if: steps.peek.outputs.paused != 'true' && (");
  });
});

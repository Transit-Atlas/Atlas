/** CIV-7359: the daily feed check looks 3 days ahead through December 27, 2026, and starts nothing on December 26. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEED_EXPIRING_DAYS } from '../../shared/rules/limits';
import { feedCheckDays } from '../feedCheckHoliday';
import { expiringFeedCandidates } from '../feedExpiryCheck';
import { pipelineRunDateYmd } from '../pipelineTimeZone';

// End dates as recorded on December 25, 2026.
const agencies = [
  { slug: 'suntran-ocala', country: 'United States', feedUrl: 'https://example.com/ocala.zip', lastPeekedExpiry: '20261223' },
  { slug: 'go', country: 'Canada', feedUrl: 'https://example.com/go.zip', lastPeekedExpiry: '20270101' },
  { slug: 'ttc', country: 'Canada', feedUrl: 'https://example.com/ttc.zip', lastPeekedExpiry: '20270102' },
];
const picked = (todayYmd: string): string[] => {
  const days = feedCheckDays(todayYmd, FEED_EXPIRING_DAYS);
  return days === null ? [] : expiringFeedCandidates(agencies, { todayYmd, days, approvals: [] }).map(c => c.slug);
};

describe('daily feed check over the 2026 holiday week', () => {
  it('December 25 and 27 pick up SunTran Ocala, not GO or TTC', () => {
    expect(picked('20261225')).toEqual(['suntran-ocala']);
    expect(picked('20261227')).toEqual(['suntran-ocala']);
  });

  it('December 28 looks 7 days ahead again, as December 24 did', () => {
    expect(feedCheckDays('20261228', FEED_EXPIRING_DAYS)).toBe(7);
    expect(feedCheckDays('20261224', FEED_EXPIRING_DAYS)).toBe(7);
    expect(picked('20261228')).toEqual(['suntran-ocala', 'go', 'ttc']);
  });

  it('goes by the date in Toronto', () => {
    expect(feedCheckDays(pipelineRunDateYmd(new Date('2026-12-26T04:59:00Z')), 7)).toBe(3);
    expect(feedCheckDays(pipelineRunDateYmd(new Date('2026-12-27T02:00:00Z')), 7)).toBeNull();
    expect(feedCheckDays(pipelineRunDateYmd(new Date('2026-12-28T04:59:00Z')), 7)).toBe(3);
    expect(feedCheckDays(pipelineRunDateYmd(new Date('2026-12-28T14:05:00Z')), 7)).toBe(7);
  });

  it('December 26 starts nothing, and says so in the log', () => {
    const dir = mkdtempSync(join(tmpdir(), 'civ-7359-'));
    try {
      const index = join(dir, 'index.json');
      const output = join(dir, 'output');
      writeFileSync(index, JSON.stringify({ agencies }));
      const log = execFileSync('sh', ['-c', 'npx tsx scripts/audit/check-expiring-feeds.ts --today 20261226 --days 7 --index "$1" --github-output "$2" 2>&1', 'sh', index, output], { encoding: 'utf8' });
      expect(log).toContain('starts nothing today');
      expect(readFileSync(output, 'utf8')).toBe('slugs=\npaused=true\n');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The refresh step also takes the agencies whose paused lines resume, so it has to read the pause itself.
    const step = readFileSync('.github/workflows/daily-feed-check.yml', 'utf8').split('- name: Refresh only the newer agencies')[1];
    expect(step.split('\n')[1]).toContain("if: steps.peek.outputs.paused != 'true' && (");
  }, 60_000);
});

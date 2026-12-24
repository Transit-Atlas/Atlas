/**
 * The five Live "now" tickers are one shared hook (useNowSec): the guard fails if a site grows its own
 * `Date.now()` interval again, or a sixth hand-built ticker appears beside the one home.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(resolve(__dirname, '../../..', f), 'utf8');

const sites = [
  'src/apps/live/components/LiveStatusPill.tsx',
  'src/apps/live/liveVehicles/useLiveCardEffects.ts',
  'src/apps/live/components/LiveStaleNote.tsx',
  'src/apps/live/components/LiveRoutePerformance.tsx',
  'src/utils/nowPeriod.ts',
];

describe('the one now ticker', () => {
  it('lives in useNowSec, with the only now interval', () => {
    const src = read('src/hooks/useNowSec.ts');
    expect(src.match(/setInterval\(/g)).toHaveLength(1);
  });

  it('every former ticker site reads the shared hook, none keeps its own interval', () => {
    for (const f of sites) {
      const src = read(f);
      expect(src, f).toContain('hooks/useNowSec');
      expect(src, f).toContain('useNowSec(');
      expect(src, f).not.toMatch(/function useNowSec/);
      expect(src, f).not.toMatch(/setInterval\(\(\) => set/);
    }
  });

  // useNowDay (nowPeriod.ts, CIV-6096) keeps its own tick: it holds its last read while not following and re-reads at
  // once on a new zone, which the shared ticker doesn't do.
  it('the sites with no other interval left keep none at all', () => {
    for (const f of sites.filter(f => !f.endsWith('LiveRoutePerformance.tsx') && !f.endsWith('nowPeriod.ts'))) {
      expect(read(f), f).not.toMatch(/setInterval\(/);
    }
  });
});

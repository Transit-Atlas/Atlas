import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TIME_PERIODS } from '../../shared/rules/periods';
import { PUBLIC_TIER_MAXES } from '../../shared/rules/frequency';
import { ABOUT_PATH, HISTORY_PATH, LIVE_PATH, RESEARCH_PATH } from '../../shared/rules/paths';
import { FEATURE_ROUTES } from '../../shared/config';
import { DIAGNOSTICS_PERFORMANCE_PATH } from '../../shared/internalPages';

// CIV-1814 (copies sweep, 2026-11-28): plain-node .mjs and Python scripts can't import the TypeScript sources, so they keep
// their own copy. Each copy must still match its one source (like liveRules.test.ts does for live-analyze.sh). The Python
// hand-checks port the rules on purpose to check the pipeline independently; the period table they start from is the spec's.
const read = (f: string) => readFileSync(f, 'utf8');
const pyTuples = (text: string, name: string) => {
  const body = new RegExp(`^${name} = \\[(.*)\\]$`, 'm').exec(text)?.[1] ?? '';
  return [...body.matchAll(/\('(\w+)', (\d+), (\d+)\)/g)].map(m => [m[1], Number(m[2]), Number(m[3])]);
};

describe('script copies match their shared source (CIV-1814)', () => {
  it('the Python hand-checks use the app\'s periods', () => {
    expect(pyTuples(read('scripts/handcheck/live-extrawait-check.py'), 'PERIODS'))
      .toEqual(TIME_PERIODS.map(p => [p.key, p.startHour, p.endHour]));
    expect(pyTuples(read('scripts/handcheck/stretch-departures.py'), 'PERIODS'))
      .toEqual(TIME_PERIODS.map(p => [p.key, p.startHour * 60, p.endHour * 60]));
  });

  it('the catalogue scan report flips the public tiers', () => {
    const tiers = /for n in \(([\d,]+)\)/.exec(read('scripts/catalog-scan/report.py'))?.[1].split(',').map(Number);
    expect(tiers).toEqual([...PUBLIC_TIER_MAXES]);
  });

  it('the layout checks visit the app\'s own page paths', () => {
    const overlay = read('scripts/audit/check-overlay-overlap.mjs');
    for (const path of [FEATURE_ROUTES.nightService, FEATURE_ROUTES.frequentService.map, LIVE_PATH]) expect(overlay).toContain(`path: '${path}'`);
    expect(overlay).toContain(`path: '${HISTORY_PATH}?`);
    const logo = read('scripts/audit/check-logo-consistency.mjs');
    for (const path of [FEATURE_ROUTES.frequentService.map, DIAGNOSTICS_PERFORMANCE_PATH, ABOUT_PATH, RESEARCH_PATH]) expect(logo).toContain(`path: '${path}'`);
  });
});

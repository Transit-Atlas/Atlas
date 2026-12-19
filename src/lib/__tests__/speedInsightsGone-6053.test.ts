import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6053 (Ryan, 2026-12-18, "1 and next"): the privacy policy no longer names Speed Insights, so its code stays out.
// If it ever comes back, the policy must name it again first (a new word-for-word OK).
const policy = readFileSync('docs/legal/PRIVACY.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, Record<string, string> | undefined>;
const code = execSync('git ls-files src shared api index.html vercel.json', { encoding: 'utf8' }).split('\n')
  .filter(f => /\.(tsx?|jsx?|mjs|html|json)$/.test(f) && !f.includes('__tests__') && !/\.test\./.test(f));

describe('Speed Insights is gone while the privacy policy says only Web Analytics (CIV-6053)', () => {
  it('the policy names Web Analytics and not Speed Insights or performance measurement', () => {
    expect(policy).toContain('Vercel provides hosting and Web Analytics;');
    expect(policy).not.toMatch(/Speed Insights|performance measurement/i);
  });

  it('no dependency, import, script or setting brings it back', () => {
    for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies]) expect(Object.keys(deps ?? {})).not.toContain('@vercel/speed-insights');
    const users = code.filter(f => /@vercel\/speed-insights|injectSpeedInsights|_vercel\/speed-insights|vitals\.vercel-insights/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
  });
});

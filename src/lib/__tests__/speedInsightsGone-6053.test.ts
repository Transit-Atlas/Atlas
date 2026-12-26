import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6053 (Ryan, 2026-12-18, "1 and next"): the privacy policy doesn't name Speed Insights, so its code stays out.
// CIV-6012: nor Vercel's visit counter, from the day the site moved to Cloudflare. If either ever comes back, the policy
// must name it again first (a new word-for-word OK).
const policy = readFileSync('docs/legal/PRIVACY.md', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, Record<string, string> | undefined>;
const code = execSync('git ls-files src shared api index.html vercel.json', { encoding: 'utf8' }).split('\n')
  .filter(f => /\.(tsx?|jsx?|mjs|html|json)$/.test(f) && !f.includes('__tests__') && !/\.test\./.test(f));

describe("Vercel's counters are gone while the privacy policy doesn't name them (CIV-6053, CIV-6012)", () => {
  it('the policy names neither of them', () => {
    expect(policy).not.toMatch(/Web Analytics|Speed Insights|performance measurement/i);
  });

  it('no dependency, import, script or setting brings one back', () => {
    for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies])
      for (const name of ['@vercel/speed-insights', '@vercel/analytics']) expect(Object.keys(deps ?? {})).not.toContain(name);
    const users = code.filter(f => /@vercel\/(speed-insights|analytics)|injectSpeedInsights|_vercel\/(speed-insights|insights)|vitals\.vercel-insights/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
  });
});

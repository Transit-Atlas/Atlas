import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { names, pins, testsReading } from '../ops/testsReading.mjs';

// CIV-7198: the two faults CIV-7189 planted passed the merge check, which ran no test for a changed data file.
describe('the tests that read a changed non-code file', () => {
  const tests = ['scripts/__tests__/studioBuilds.test.ts', 'pipeline/__tests__/releaseDiff.test.ts'];

  it('finds the test that reads a config file', () => {
    expect(testsReading(['config/studio-builds.json'], tests).tests).toContain('scripts/__tests__/studioBuilds.test.ts');
  });
  it('finds the test that reads a fixture, deleted or not', () => {
    expect(testsReading(['pipeline/__tests__/fixtures/release-diff/gone-live.json'], tests).tests).toContain('pipeline/__tests__/releaseDiff.test.ts');
  });
  it('says so when no test can be tied to a file', () => {
    expect(testsReading(['zz-new/thing.csv'], tests)).toEqual({ tests: [], untied: ['zz-new/thing.csv'] });
  });
  it('takes a folder name alone only from a file that lists folders, and never a bare glob', () => {
    expect(names('release-diff', 'a/release-diff/x.json', true)).toBe(true);
    expect(names('release-diff', 'a/release-diff/x.json', false)).toBe(false);
    expect(names('*.json', 'a/x.json', true)).toBe(false);
  });
  // CIV-7301: a made-up config file matched 39 tests that only say "config", so the full suite never ran for it.
  it('runs every test for a file no test surely reads', () => {
    const all = execFileSync('git', ['ls-files', '*.test.ts', '*.test.tsx'], { encoding: 'utf8' }).split('\n').filter(f => f && existsSync(f));
    // In pieces, so this file doesn't itself name them.
    const madeUp = [`config/${'made'}${'up'}/${'zz'}${'qq'}.json`, `public/${'zz'}/index.json`];
    expect(testsReading([...madeUp, 'config/studio-builds.json', 'vercel.json'], all).untied).toEqual(madeUp);
  }, 60_000);
  it('counts the merge\'s own checks as readers, and a snapshot as its test\'s', () => {
    const snap = 'pipeline/__tests__/__snapshots__/cardRowSweep-1069.test.ts.snap';
    expect(testsReading(['scripts/line-counts-baseline.json', 'scripts/lint-baseline.json', 'scripts/duplicates-baseline.json', 'docs/data/AGENCY_EXCEPTIONS.md'], tests).untied).toEqual([]);
    expect(testsReading([snap], ['pipeline/__tests__/cardRowSweep-1069.test.ts'])).toEqual({ tests: ['pipeline/__tests__/cardRowSweep-1069.test.ts'], untied: [] });
  });
  it('is never sure of a bare name, unless it is a file at the root or the only folder of that name', () => {
    expect(pins('index.json', 'data/index.json', true, () => true)).toBe(false);
    expect(pins('vercel.json', 'vercel.json', false, () => false)).toBe(true);
    expect(pins('release-diff', 'a/release-diff/x.json', true, () => true)).toBe(true);
    expect(pins('release-diff', 'a/release-diff/x.json', true, () => false)).toBe(false);
    expect(pins('config', 'config/x.json', true, () => true)).toBe(false);
    expect(pins('fixtures/a', 'x/fixtures/a/b.json', false, () => true)).toBe(false);
  });
  it('reads every character of a glob path as itself, except its stars (CIV-7260)', () => {
    expect(names('a\\d/*.json', 'a\\d/x.json', false)).toBe(true);
    expect(names('a\\d/*.json', 'a5/x.json', false)).toBe(false);
    expect(names('pages/[slug]/*.json', 'pages/[slug]/x.json', false)).toBe(true);
    expect(names('pages/[slug]/*.json', 'pages/s/x.json', false)).toBe(false);
    expect(names('a+b/(c)/**/*.json', 'a+b/(c)/d/e/x.json', false)).toBe(true);
    expect(names('a/**/*.json', 'a/x.json', false)).toBe(true);
    expect(names('a/*.json', 'a/b/x.json', false)).toBe(false);
  });
});

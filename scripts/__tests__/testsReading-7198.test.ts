import { describe, expect, it } from 'vitest';
import { names, testsReading } from '../ops/testsReading.mjs';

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
});

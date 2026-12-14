import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { arg } from '../lib/cliArg';

// CIV-5655: nine scripts read "the value after a flag" with their own copy over process.argv.slice(2); they now import
// arg. The values below are what the old copies returned for the same command line.

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const SCRIPTS = [
  'scripts/ops/post-publish-check.ts',
  'scripts/live/live-trip-times.ts',
  'scripts/studio/studio-live-sync.ts',
  'scripts/studio/studio-builds.ts',
  'scripts/studio/studio-files-upload.ts',
  'scripts/audit/audit-card-text.ts',
  'scripts/audit/validate-changed-feeds.ts',
  'scripts/audit/weekly-feed-accuracy.ts',
  'scripts/audit/audit-route-labels.ts',
];

describe('CIV-5655: the scripts read flag values through arg', () => {
  const saved = process.argv;
  afterEach(() => { process.argv = saved; });

  it('gives what the old argv.slice(2) copy gave', () => {
    process.argv = ['node', 'script.ts', 'out.json', '--feeds', 'dir', '--slugs', 'ttc,go', '--dry-run', '--only'];
    expect(arg('--feeds')).toBe('dir');
    expect(arg('--slugs')).toBe('ttc,go');
    expect(arg('--dry-run')).toBe('--only');
    expect(arg('--only')).toBeUndefined();
    expect(arg('--out')).toBeUndefined();
  });

  it('keeps no private copy in the scripts that had one', () => {
    for (const path of SCRIPTS) {
      const text = source(path);
      expect(text, path).not.toMatch(/const (?:opt|flag) = \(\w+: string\) => \{ const i = \w+\.indexOf/);
      expect(text, path).toMatch(/import \{ arg \} from '\.\.\/lib\/cliArg(?:\.js)?';/);
    }
  });
});

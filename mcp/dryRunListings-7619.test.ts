import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** CIV-7619: each half of a test rebuild listed the live release's 44,600 files, 46 billed requests, for one line in the log. */
const source = readFileSync(new URL('./releaseMcpFiles.ts', import.meta.url), 'utf8');
const [dry, publish] = source.slice(source.indexOf('\nif (dryRun) {')).split('\n} else {');

describe('listing the live release in R2', () => {
  it('is left out of a dry run unless --count-writes asks for it', () => {
    expect(dry.match(/plan\(|listFolder\(/g)).toEqual(['plan(']);
    expect(dry).toMatch(/if \(args\.includes\('--count-writes'\)\) try \{\s+console\.log\(`Dry run: \$\{say\(await plan\(false\)\)\}`\);/);
    expect(readFileSync(new URL('../.github/workflows/rebuild-release.yml', import.meta.url), 'utf8')).not.toContain('--count-writes');
  });
  it('stays in a publish, which sends only what changed and checks every file before the manifest', () => {
    expect(publish).toContain('const p = await plan();');
    expect(publish).toContain('await listFolder(id, true)');
  });
});

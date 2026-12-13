import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * CIV-4751: each N-code names one notice, and a number is never reused (shared/noticeCopy.ts header; rules-wording.md).
 * N134 was the diversion line and the analytics settings intro at once. A code is declared by a comment that starts
 * with it ("// N64 analytics-setting"); this fails when one code is declared with two names, except the families
 * below, where one notice has its variants named apart (copied / couldn't copy, and so on).
 */
const DIR = resolve(__dirname, '../../../shared/noticeCopy');
const SOURCES = [resolve(DIR, '../noticeCopy.ts'), ...readdirSync(DIR).filter(f => f.endsWith('.ts')).map(f => join(DIR, f))];

/** One notice, several named variants. A new entry needs the variants to be the same notice, not a reused number. */
const FAMILIES: Record<string, readonly string[]> = {
  N47: ['copy-denied', 'link-copied'],
  N50: ['location-timeout', 'location-unavailable'],
  N67: ['loading-selection', 'selection-failed'],
  N68: ['map-error', 'view-error'],
  N69: ['report-needs-detail', 'report-needs-reason'],
};
/** Words a declaration line's prose can put after a code ("N29 with…"): not names. */
const NOT_NAMES = new Set(['and', 'with', 'for', 'is', 'itself', 'version', 'versions', 'open', 'optional']);

function declaredCodes(sources: readonly string[]): Map<string, Set<string>> {
  const names = new Map<string, Set<string>>();
  for (const src of sources) {
    for (const line of src.split('\n')) {
      if (!/^\s*\/\/\s*N\d+ [a-z]/.test(line)) continue;
      for (const [, code, name] of line.matchAll(/\b(N\d+) ([a-z][a-z0-9-]*[a-z0-9])/g)) {
        if (NOT_NAMES.has(name)) continue;
        names.set(code, (names.get(code) ?? new Set()).add(name));
      }
    }
  }
  return names;
}

const clashes = (names: Map<string, Set<string>>) =>
  [...names].filter(([code, set]) => set.size > 1 && !(FAMILIES[code] && [...set].every(n => FAMILIES[code].includes(n))))
    .map(([code, set]) => `${code}: ${[...set].join(', ')}`);

describe('N-codes are never reused (CIV-4751)', () => {
  it('declares each code with one name, or one family of variants', () => {
    expect(clashes(declaredCodes(SOURCES.map(f => readFileSync(f, 'utf8'))))).toEqual([]);
  });

  it('catches a reused number', () => {
    const reused = declaredCodes(['// N134 diversion-held', 'const x = 1;\n// N134 analytics-settings-intro (moved)']);
    expect(clashes(reused)).toEqual(['N134: diversion-held, analytics-settings-intro']);
    expect(clashes(declaredCodes(['// N47 link-copied', '// N47 copy-denied']))).toEqual([]);
  });
});

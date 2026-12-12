import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicTierIndex } from '../../shared/publicTierIndex';
import { PUBLIC_TIER_MAXES } from '../../shared/rules/frequency';

// CIV-4265 (CIV-3534): a headway's public tier position comes from shared/publicTierIndex.ts. The period-figures audit
// had its own copy (a TIER_MAXES rebuilt from HEADWAY_TIERS, counted with .filter), which also shadowed the different
// TIER_MAXES in shared/rules/frequency.ts. This fails if a source file works a tier position out by hand again.
const root = join(__dirname, '../..');
const MODULE = 'shared/publicTierIndex.ts';
const DIRS = ['src', 'shared', 'mcp', 'scripts', 'api', 'local-api', 'workers', 'pipeline'];

function sources(dir: string): string[] {
  const out: string[] = [];
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

const RULES: Array<{ what: string; pattern: RegExp }> = [
  { what: 'a tier position counted or searched on a tier list (TIER_MAXES.filter / .findIndex)', pattern: /TIER_MAXES\s*\.\s*(filter|findIndex)\s*\(/ },
  // The finite maxes are PUBLIC_TIER_MAXES itself (the full list, with Infinity, stays allowed: audits grade with it).
  { what: 'PUBLIC_TIER_MAXES rebuilt from HEADWAY_TIERS', pattern: /HEADWAY_TIERS\s*\.\s*map\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1\s*\.\s*max\s*\)\s*\.\s*filter\s*\(\s*Number\.isFinite/ },
];

const offending = (text: string, pattern: RegExp) => text.split('\n')
  .map((line, i) => ({ line, n: i + 1 }))
  .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line));

describe('public tier guard (CIV-4265)', () => {
  const files = DIRS.flatMap(d => sources(join(root, d))).map(p => ({ rel: relative(root, p), text: readFileSync(p, 'utf8') }));

  it('reads real source files', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some(f => f.rel === MODULE)).toBe(true);
  });

  for (const { what, pattern } of RULES) {
    it(`no ${what} outside ${MODULE}`, () => {
      const hits = files
        .filter(f => f.rel !== MODULE)
        .flatMap(f => offending(f.text, pattern).map(({ line, n }) => `${f.rel}:${n}: ${line.trim()}`));
      expect(hits).toEqual([]);
    });
  }

  it('catches the copies it replaced', () => {
    const copies = [
      'const TIER_MAXES = HEADWAY_TIERS.map(t => t.max).filter(Number.isFinite);',
      'const tierOf = (v: number) => TIER_MAXES.filter(max => v > max).length;',
      '  const i = PUBLIC_TIER_MAXES.findIndex(max => headway <= max);',
    ];
    for (const line of copies) expect(RULES.some(r => r.pattern.test(line)), line).toBe(true);
  });

  it("the audit's old count gives the same tier as publicTierIndex for every headway", () => {
    const oldTierOf = (v: number) => PUBLIC_TIER_MAXES.filter(max => v > max).length;
    for (let v = 0; v <= 200; v += 0.25) expect(publicTierIndex(v), String(v)).toBe(oldTierOf(v));
  });
});

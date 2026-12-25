import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareAgencySides, comparedAgencies, compareSides, readSide } from '../audit/compare-dry-runs.js';
import { readParts, splitAgencies, writePart } from '../audit/compareParts.js';

const row = (over: Record<string, unknown> = {}) => ({ properties: {
  routeId: '20', routeShortName: '20', day: 'Weekday', directionId: 0, headsign: 'Kennedy Plaza',
  tier: '15', departuresInDay: 57, nightService: false, nightService30: false, nightService60: false, nightService90: false,
  stopHeadways: { a: 15, b: 15 }, stopTiers: { a: '15', b: '15' }, ...over,
} });
const root = mkdtempSync(join(tmpdir(), 'cmp-parts-'));
const slugs = ['ripta', 'ttc', 'cta', 'go-transit', 'st-johns'];
const side = (name: 'base' | 'change') => {
  const dir = join(root, name);
  for (const d of ['agencies', 'report/derived-reprocess', 'report/release-diff']) mkdirSync(join(dir, d), { recursive: true });
  slugs.forEach((slug, i) => {
    const over = name === 'change' && i % 2 === 0 ? { tier: '30', departuresInDay: 20 + i, nightService30: true } : {};
    writeFileSync(join(dir, 'agencies', `${slug}.json`), JSON.stringify({ features: Array.from({ length: i + 1 }, (_, n) => row({ routeId: `${n}`, routeShortName: `${n}`, ...over })) }));
  });
  writeFileSync(join(dir, 'report/derived-reprocess/report.json'), JSON.stringify({ agencies: slugs.map(slug => ({ slug, status: 'processed' })) }));
  return dir;
};
const dirs = { base: side('base'), change: side('change') };

describe('the dry-run comparison in parts (CIV-7191)', () => {
  it('gives every agency to exactly one part, the largest ones apart', () => {
    const parts = splitAgencies(new Map([['a', 1], ['b', 90], ['c', 80], ['d', 5], ['e', 4]]), 2);
    expect(parts).toEqual([['b', 'a'], ['c', 'd', 'e']]);
    expect(splitAgencies(new Map([['a', 1]]), 4)).toEqual([['a']]);
  });

  it('puts the parts together into what one process finds', () => {
    const [base, change] = [readSide(dirs.base), readSide(dirs.change)];
    const files = splitAgencies(comparedAgencies(base, change), 3).map((part, i) => {
      const file = join(root, `part-${i}.jsonl`);
      writePart(part, file, slug => compareAgencySides(slug, base, change));
      return file;
    });
    const whole = compareSides(base, change);
    expect(whole.diffs.length).toBeGreaterThan(0);
    expect(compareSides(base, change, undefined, undefined, undefined, readParts(files, slugs))).toEqual(whole);
    expect(() => readParts(files.slice(1), slugs)).toThrow(/gave no result for/);
  });

  it('writes the same summary and diffs from the command, and stops when a part fails', () => {
    const run = (parts: number) => {
      const out = join(root, `out-${parts}`);
      execFileSync('npx', ['tsx', 'scripts/audit/compare-dry-runs.ts', `--base=${dirs.base}`, `--change=${dirs.change}`, `--out=${out}.md`, `--json=${out}.json`, `--parts=${parts}`], { stdio: 'ignore' });
      return [readFileSync(`${out}.md`, 'utf8'), readFileSync(`${out}.json`, 'utf8')];
    };
    expect(run(3)).toEqual(run(1));
    writeFileSync(join(dirs.change, 'agencies', 'cta.json'), '{ cut off');
    expect(() => run(3)).toThrow();
  }, 120_000);
});

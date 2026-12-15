/**
 * CIV-5850: CSV text is read through the shared parser in pipeline/parseGtfs.ts (parseCsv / parseCsvStream), so every
 * reader trims values and reads quoted headers, commas, doubled quotes and newlines the same way. A direct Papa.parse
 * in new code would silently lose the trim and header handling, so it is forbidden outside that one file.
 *
 * Exceptions: pipeline/historyRouteSplits.ts imports papaparse only to write CSV (Papa.unparse); the four .mjs tools
 * run under plain node (package.json scripts), which cannot import the TypeScript helper, so they parse with Papa
 * directly as scripts/research/coverage-grid/src/population.mjs does.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SELF = 'pipeline/__tests__/csvParseGuard-5850.test.ts';
const DIRECT_PARSE = /\bPapa\.parse\s*\(/;
// A static papaparse import at the start of a line (the heavyLibsGuard.test.ts pattern): catches an aliased parse too.
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"]papaparse['"]|(?:^|\n)\s*import\s*['"]papaparse['"]/;

/** Files allowed a direct Papa.parse: the shared parser itself, and the plain-node .mjs tools. */
const PARSE_OK = new Set([
  'pipeline/parseGtfs.ts',
  'scripts/research/coverage-grid/src/population.mjs',
  'scripts/audit/validate-gtfs-flex.mjs',
  'scripts/build/build-gtfs-flex-metadata.mjs',
  'scripts/build/build-gtfs-flex-on-demand.mjs',
]);
/** TS files allowed to import papaparse: the shared parser, and historyRouteSplits.ts (Papa.unparse only). */
const IMPORT_OK = new Set(['pipeline/parseGtfs.ts', 'pipeline/historyRouteSplits.ts']);

const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
  if (f === 'node_modules') return [];
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mjs|js)$/.test(f) ? [p] : [];
});
const scanned = ['pipeline', 'scripts', 'src', 'shared'].flatMap(files).filter(p => join(p) !== SELF);

describe('CSV goes through the shared parser (CIV-5850)', () => {
  it('no direct Papa.parse outside pipeline/parseGtfs.ts (plain-node .mjs tools excepted)', () => {
    const hits = scanned.filter(p => !PARSE_OK.has(p) && DIRECT_PARSE.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('no papaparse import in TypeScript outside pipeline/parseGtfs.ts (historyRouteSplits unparse excepted)', () => {
    const hits = scanned.filter(p => /\.tsx?$/.test(p) && !IMPORT_OK.has(p) && STATIC_IMPORT.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('the patterns catch a direct parse and a static import, and let the shared helper through', () => {
    expect(DIRECT_PARSE.test('const rows = Papa.parse(text, {}).data;')).toBe(true);
    expect(DIRECT_PARSE.test("zip.file('x.txt', Papa.unparse(rows));")).toBe(false);
    expect(DIRECT_PARSE.test('parseCsv<Record<string, string>>(text)')).toBe(false);
    expect(STATIC_IMPORT.test(`import Papa from 'papaparse';`)).toBe(true);
    expect(STATIC_IMPORT.test(`import { parseCsv } from './parseGtfs.js';`)).toBe(false);
  });
});

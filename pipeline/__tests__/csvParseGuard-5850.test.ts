/**
 * CIV-5850: CSV text is read through the shared parser in pipeline/parseGtfs.ts (parseCsv / parseCsvStream), so every
 * reader trims values and reads quoted headers, commas, doubled quotes and newlines the same way. A direct Papa.parse
 * in new code would silently lose the trim and header handling, so it is forbidden outside that one file.
 *
 * One exception: pipeline/historyRouteSplits.ts imports papaparse only to write CSV (Papa.unparse). The .mjs tools load
 * the helper through tsx (package.json runs them with tsx; coverage-grid's population.mjs uses tsImport), so none of
 * them parses with Papa directly.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsvRecords, parseCsvResult } from '../parseGtfs';

const SELF = 'pipeline/__tests__/csvParseGuard-5850.test.ts';
const DIRECT_PARSE = /\bPapa\.parse\s*\(/;
// A static papaparse import at the start of a line (the heavyLibsGuard.test.ts pattern): catches an aliased parse too.
const STATIC_IMPORT = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"]papaparse['"]|(?:^|\n)\s*import\s*['"]papaparse['"]/;

/** The only file allowed a direct Papa.parse: the shared parser itself (the .mjs tools load it through tsx). */
const PARSE_OK = new Set(['pipeline/parseGtfs.ts']);
/** TS files allowed to import papaparse: the shared parser, and historyRouteSplits.ts (Papa.unparse only). */
const IMPORT_OK = new Set(['pipeline/parseGtfs.ts', 'pipeline/historyRouteSplits.ts']);

const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
  if (f === 'node_modules') return [];
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p) : /\.(tsx?|mjs|js)$/.test(f) ? [p] : [];
});
const scanned = ['pipeline', 'scripts', 'src', 'shared'].flatMap(files).filter(p => join(p) !== SELF);

describe('CSV goes through the shared parser (CIV-5850)', () => {
  it('no direct Papa.parse outside pipeline/parseGtfs.ts', () => {
    const hits = scanned.filter(p => !PARSE_OK.has(p) && DIRECT_PARSE.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('no papaparse import outside pipeline/parseGtfs.ts (historyRouteSplits unparse excepted)', () => {
    const hits = scanned.filter(p => !IMPORT_OK.has(p) && STATIC_IMPORT.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('the patterns catch a direct parse and a static import, and let the shared helper through', () => {
    expect(DIRECT_PARSE.test('const rows = Papa.parse(text, {}).data;')).toBe(true);
    expect(DIRECT_PARSE.test("zip.file('x.txt', Papa.unparse(rows));")).toBe(false);
    expect(DIRECT_PARSE.test('parseCsv<Record<string, string>>(text)')).toBe(false);
    expect(STATIC_IMPORT.test(`import Papa from 'papaparse';`)).toBe(true);
    expect(STATIC_IMPORT.test(`import { parseCsv } from './parseGtfs.js';`)).toBe(false);
  });
  it('the header-less and checked readers keep the shared dialect', () => {
    expect(parseCsvRecords(' a ,"b, c"\n\n"x ""y""\nz",2\n')).toEqual([['a', 'b, c'], ['x "y"\nz', '2']]);
    expect(parseCsvResult<Record<string, string>>('"id", name\n1 ,"A, B"\n')).toEqual({ rows: [{ id: '1', name: 'A, B' }], errors: [] });
    expect(parseCsvResult('id,name\n1,"open\n').errors.length).toBeGreaterThan(0);
  });
});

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
import { csvTextRows, parseCsvText } from '../../shared/csvText';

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
const scanned = ['pipeline', 'scripts', 'src', 'shared', 'mcp', 'local-api', 'workers'].flatMap(files).filter(p => join(p) !== SELF);

/** The one browser-safe whole-text reader (shared/csvText.ts): a hand quoted-field state machine anywhere else is a copy. */
const FIELD_ACCUM = /field \+=/;
const FIELD_OK = new Set(['shared/csvText.ts']);

describe('CSV goes through the shared parser (CIV-5850)', () => {
  it('no direct Papa.parse outside pipeline/parseGtfs.ts', () => {
    const hits = scanned.filter(p => !PARSE_OK.has(p) && DIRECT_PARSE.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('no papaparse import outside pipeline/parseGtfs.ts (historyRouteSplits unparse excepted)', () => {
    const hits = scanned.filter(p => !IMPORT_OK.has(p) && STATIC_IMPORT.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('no hand quoted-field parser outside shared/csvText.ts (the browser-safe reader)', () => {
    const hits = scanned.filter(p => !FIELD_OK.has(p) && FIELD_ACCUM.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
    expect(FIELD_ACCUM.test('else field += c;')).toBe(true);
  });
  it('the browser-safe reader keeps the dialect the small readers had: trim, BOM, quoted commas and newlines, short rows padded', () => {
    expect(parseCsvText('\ufeffroute_id , route_short_name,route_long_name\r\n 1 ,"501","Queen, ""King"" car"\r\n\r\n2,,"Line\n2"\n3,only\n,,\n')).toEqual([
      { route_id: '1', route_short_name: '501', route_long_name: 'Queen, "King" car' },
      { route_id: '2', route_short_name: '', route_long_name: 'Line\n2' },
      { route_id: '3', route_short_name: 'only', route_long_name: '' },
    ]);
    expect(parseCsvText('a,b\n1,"x')).toEqual([{ a: '1', b: 'x' }]);
    expect(csvTextRows(' a ,"b, c"\n\n"x ""y""\nz",2\n')).toEqual([[' a ', 'b, c'], ['x "y"\nz', '2']]);
    expect(parseCsvText('CBSA,NAME,LSAD,POPESTIMATE2024\n31080,"Los Angeles-Long Beach-Anaheim, CA",Metropolitan Statistical Area,12477757\n')).toEqual([
      { CBSA: '31080', NAME: 'Los Angeles-Long Beach-Anaheim, CA', LSAD: 'Metropolitan Statistical Area', POPESTIMATE2024: '12477757' },
    ]);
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

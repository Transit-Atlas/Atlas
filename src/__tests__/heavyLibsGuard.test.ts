import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// CIV-4936: the zip and CSV readers are pipeline libraries. Site code (src/, shared/) may load them only with a
// dynamic import() at the feature that needs them, so they never land in the bundle every page downloads.
const files = (dir: string): string[] => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? (f === '__tests__' ? [] : files(p)) : /\.(tsx?|mjs|js)$/.test(f) ? [p] : [];
});

const STATIC = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"](jszip|papaparse)['"]|(?:^|\n)\s*import\s*['"](jszip|papaparse)['"]|require\(\s*['"](jszip|papaparse)['"]\s*\)/;

describe('heavy libraries load on demand (CIV-4936)', () => {
  it('no static jszip or papaparse import in src/ or shared/', () => {
    const hits = [...files('src'), ...files('shared')].filter(p => STATIC.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('the pattern catches a static import and lets a dynamic one through', () => {
    expect(STATIC.test(`import JSZip from 'jszip';`)).toBe(true);
    expect(STATIC.test(`import { parse } from "papaparse";`)).toBe(true);
    expect(STATIC.test(`const { default: JSZip } = await import('jszip');`)).toBe(false);
  });
});

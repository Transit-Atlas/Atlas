import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'vitest';
import { expectOnlyShrinks } from './onlyShrinks';

// CIV-6349 (Ryan: "Do we need to see if this issue is bigger than just Studio"): every link word is declared once in
// shared/urlSchema.ts and every page reads the address through it, so a word one page understands works on all of them
// (CIV-6324: /studio?agency= was dropped because Studio read only its path). This counts the places that still read the
// address themselves (useSearchParams, new URLSearchParams, searchParams.get/has, useParams); the count may only go down,
// and no new file may start doing it. Writers that build a link count too until they go through urlSchema's codecs.
const root = join(__dirname, '../..');
const DIRS = ['src', 'shared'];
const ALLOWED = new Set(['shared/urlSchema.ts']);
const PATTERN = /useSearchParams\(|new URLSearchParams\(|searchParams\.(?:get|has|getAll)\(|useParams\(/g;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

describe('pages read the address only through urlSchema (CIV-6349)', () => {
  it('no file reads the address itself more than it did', () => {
    const found: Record<string, number> = {};
    for (const file of DIRS.flatMap(d => sources(join(root, d)))) {
      const rel = relative(root, file);
      if (ALLOWED.has(rel)) continue;
      const n = readFileSync(file, 'utf8').match(PATTERN)?.length ?? 0;
      if (n) found[rel] = n;
    }
    expectOnlyShrinks('addressReads', found, {
      about: 'CIV-6349: files that read the address themselves instead of through shared/urlSchema.ts. Only shrinks; parts B and C of CIV-6349 bring it to empty.',
    });
  });
});

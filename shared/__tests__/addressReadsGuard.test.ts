import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6349 (Ryan: "Do we need to see if this issue is bigger than just Studio"): every link word is declared once in
// shared/urlSchema.ts and every page reads the address through it, so a word one page understands works on all of them
// (CIV-6324: /studio?agency= was dropped because Studio read only its path). This counts the places that still read the
// address themselves (a key read with .get/.has, or the router's useParams); none may (CIV-6349 part C emptied the
// baseline), so a new one fails until it reads through urlSchema.
const root = join(__dirname, '../..');
const DIRS = ['src', 'shared'];
// The link layer itself: urlSchema, the map's codecs that need more than one key or the catalog (shareUrlState, as
// urlSchema's header says), Studio's link reader (studioAgencies), the address writer that merges into it
// (syncUrlParams) and the link-preview server code (sharePreview).
const ALLOWED = new Set(['shared/urlSchema.ts', 'shared/shareUrlState.ts', 'shared/studioAgencies.ts', 'shared/syncUrlParams.ts', 'shared/sharePreview.ts']);
// A read of one key (searchParams.get('x'), new URLSearchParams(search).get('x')) or of the router's path params.
// Building a link (new URLSearchParams({ ... })) and handing a search to urlSchema's readers is not a read.
const PATTERN = /useParams\(|\b(?:searchParams|params|sp|q|query|urlParams)\.(?:get|has|getAll)\(|URLSearchParams\([^;]*?\)\.(?:get|has|getAll)\(/g;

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
  it('no page reads the address itself', () => {
    const found: Record<string, number> = {};
    for (const file of DIRS.flatMap(d => sources(join(root, d)))) {
      const rel = relative(root, file);
      if (ALLOWED.has(rel)) continue;
      const n = readFileSync(file, 'utf8').match(PATTERN)?.length ?? 0;
      if (n) found[rel] = n;
    }
    expect(found).toEqual({});
  });
});

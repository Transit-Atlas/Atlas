import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_BETA_R2_PUBLIC_URL, SITE_URL } from '../../shared/rules/paths';

// CIV-4864: index.html and vercel.json can't import paths.ts, so their hand-typed origins
// are checked here: each must be the shared value, and a new origin in these files fails until it is listed.
const ROOT = join(__dirname, '../..');
const originsIn = (file: string) => [...readFileSync(join(ROOT, file), 'utf8').matchAll(/https:\/\/[A-Za-z0-9.-]+/g)].map(m => m[0]);
const THIRD_PARTY = new Set(['https://schema.org']);

describe('hand-typed site origins equal shared/rules/paths.ts (CIV-4864)', () => {
  it.each([
    ['index.html', Array(9).fill(SITE_URL)],
    ['vercel.json', [DEFAULT_BETA_R2_PUBLIC_URL]],
  ])('%s', (file, expected) => {
    expect(originsIn(file).filter(o => !THIRD_PARTY.has(o))).toEqual(expected);
  });
});

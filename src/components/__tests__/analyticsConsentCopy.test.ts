import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3405: the analytics prompt and the Privacy and analytics panel take every word from noticeCopy.ts, so a wording
// change happens in one place (rules-wording: notice wording, one source).
const src = readFileSync(resolve(__dirname, '../AnalyticsConsent.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

describe('analytics consent copy', () => {
  it('has no words typed into its JSX', () => {
    expect(src.match(/>\s*[A-Z][a-z][^<{]*</g) ?? []).toEqual([]);
  });
  it('has no button labels typed as strings', () => {
    expect(src.match(/label:\s*['"`]/g) ?? []).toEqual([]);
  });
});

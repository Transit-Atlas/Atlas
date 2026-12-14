import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-5661: build-agency-page-summaries read the public data URL as
// (process.env.R2_PUBLIC_URL || DEFAULT_R2_PUBLIC_URL) without a trailing slash; it now imports R2_PUBLIC_URL, which
// reads the same thing under Node. The corridors scripts read VITE_R2_PUBLIC_URL instead, which R2_PUBLIC_URL doesn't
// read under Node, so they keep their own.

const source = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('CIV-5661: the agency-page build reads R2_PUBLIC_URL', () => {
  it('R2_PUBLIC_URL reads process.env.R2_PUBLIC_URL first, then (under Node, with no import.meta.env) the default, minus a trailing slash', () => {
    const config = source('shared/config.ts');
    expect(config).toMatch(/if \(typeof process !== 'undefined' && process\.env\?\.R2_PUBLIC_URL\) \{\n\s+return process\.env\.R2_PUBLIC_URL;/);
    expect(config).toMatch(/return DEFAULT_R2_PUBLIC_URL;\n\};\n\nexport const R2_PUBLIC_URL = getR2PublicUrl\(\)\.replace\(\/\\\/\$\/, ''\);/);
  });
  it('keeps no private copy', () => {
    const text = source('scripts/build/build-agency-page-summaries.ts');
    expect(text).not.toMatch(/process\.env\.R2_PUBLIC_URL/);
    expect(text).toMatch(/const base = R2_PUBLIC_URL;/);
  });
});

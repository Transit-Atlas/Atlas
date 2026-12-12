import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { X_HANDLE } from '../../../shared/pageNames';

// CIV-4693: every page's share card names Atlas's X account, from the one constant beside the site name.
describe('twitter:site (CIV-4693)', () => {
  it('index.html carries X_HANDLE as twitter:site', () => {
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8');
    expect(html).toContain(`<meta name="twitter:site" content="${X_HANDLE}" />`);
  });
});

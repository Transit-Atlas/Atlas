import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAGE_VIEWS_FIXED_ON, pageViewsOverCounted } from '../analyticsReport';

// CIV-5807 (Ryan asked whether the "Page views before Nov 22, 2026 read high" note is still relevant): it shows while the
// window or the one it's compared with reaches before the fix, and goes by itself after.
describe('page views note (CIV-5807)', () => {
  it('shows while the prior 28 days reach before the fix, and not after', () => {
    expect(PAGE_VIEWS_FIXED_ON).toBe('2026-11-22');
    // 28 days to Dec 13 start Nov 16; the prior 28 start Oct 19.
    expect(pageViewsOverCounted(28, '2026-12-13')).toBe(true);
    // The last day the comparison still reaches back: 56 days ending Jan 16 start Nov 22.
    expect(pageViewsOverCounted(28, '2027-01-15')).toBe(true);
    expect(pageViewsOverCounted(28, '2027-01-16')).toBe(false);
    expect(pageViewsOverCounted(14, '2026-12-19')).toBe(false);
    expect(pageViewsOverCounted(14, '2026-12-18')).toBe(true);
  });
  it('the page decides with it and dates the note from the one constant', () => {
    const page = readFileSync(resolve(__dirname, '../../src/pages/AnalyticsPage.tsx'), 'utf8');
    expect(page).toMatch(/pageViewsOverCounted\(w\.days,/);
    expect(page).toMatch(/C\.pageViewsNote\(shortDate\(PAGE_VIEWS_FIXED_ON\)/);
    // The code, not its comments (which quote Ryan's dated words), never types the date.
    const code = page.split('\n').filter(l => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
    expect(code).not.toMatch(/2026-11-22|Nov 22/);
  });
});

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5394 (Ryan: "i have to zoom out in my own browser to 80%"; "The fix was to make all the UI smaller"): the root size
// every rem is built on. This fails if the computer default grows back, or if a second root size appears elsewhere.
const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
// CIV-7391: the sizes are percentages of the browser's text size; these are their pixels at its default.
const BROWSER_DEFAULT_PX = 16;
const OLD_ROOT_PX = 14;
const COMPUTER_SCALE = 0.8;

describe('root font size (CIV-5394)', () => {
  it('is 80% of the old 14px on a computer (1024px and wider), and 14px below, at the default browser text size', () => {
    const base = /html\s*\{[^}]*font-size:\s*([\d.]+)%/.exec(css);
    const computer = /@media\s*\(min-width:\s*1024px\)\s*\{\s*html\s*\{\s*font-size:\s*([\d.]+)%/.exec(css);
    expect(Number(base?.[1]) / 100 * BROWSER_DEFAULT_PX).toBe(OLD_ROOT_PX);
    expect(Number(computer?.[1]) / 100 * BROWSER_DEFAULT_PX).toBeCloseTo(OLD_ROOT_PX * COMPUTER_SCALE, 5);
  });

  it('sizes the type scale in rem, so no size stays fixed when the root shrinks', () => {
    const theme = /@theme\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(theme).toMatch(/--text-xs:/);
    expect(theme).not.toMatch(/--text-[\w-]+:\s*[\d.]+px/);
  });

  it('sets the root size in this one file only', () => {
    expect(css.match(/html\s*\{[^}]*font-size/g)).toHaveLength(2);
  });
});

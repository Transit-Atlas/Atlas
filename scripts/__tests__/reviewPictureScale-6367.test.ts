/** CIV-6367: a review page fails when it shows a picture over 1.5x smaller than its own width (labels about 8 px). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAIR_SHOW_PX, STACK_SHOW_PX, pngWidth, reviewPageScaleProblem, reviewShowWidth } from '../reviewPictureScale';

const ROOT = join(import.meta.dirname, '../..');
const png = (width: number) => { const b = new Uint8Array(24); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); new DataView(b.buffer).setUint32(16, width); return b; };
const page = (main: string) => `<html><body><main class="${main}"><div class="pair"><figure><div class="shot"><img src="today.png"></div></figure><figure><img src="after.png"></figure></div></main></body></html>`;
const widths = (w: Record<string, number>) => (file: string) => w[file.split('/').pop()!] ?? null;

describe('review pictures stay readable (CIV-6367)', () => {
  it('reads a PNG width from its header, and nothing else', () => {
    expect(pngWidth(png(1640))).toBe(1640);
    expect(pngWidth(new Uint8Array(30))).toBeNull();
  });
  it('fails the CIV-6367 picture: 1640 px shown at 656 in a pair', () => {
    const problem = reviewPageScaleProblem(page('fit'), '/x', widths({ 'today.png': 1640, 'after.png': 900 }));
    expect(problem).toContain('today.png is 1640 px wide, shown at 656 px (2.5x smaller)');
    expect(problem).not.toContain('after.png');
  });
  it('passes pictures that fit, and a wide pair once stacked', () => {
    expect(reviewPageScaleProblem(page('fit'), '/x', widths({ 'today.png': 984, 'after.png': 600 }))).toBeNull();
    expect(reviewShowWidth(page('fit stack'))).toBe(STACK_SHOW_PX);
    expect(reviewPageScaleProblem(page('fit stack'), '/x', widths({ 'today.png': 1640, 'after.png': 1210 }))).toBeNull();
    expect(reviewShowWidth(page('fit'))).toBe(PAIR_SHOW_PX);
  });
  it('check:review-pages runs it', () => {
    expect(readFileSync(join(ROOT, 'scripts/audit/check-review-pages.ts'), 'utf8')).toContain('reviewPageScaleProblem(');
  });
});

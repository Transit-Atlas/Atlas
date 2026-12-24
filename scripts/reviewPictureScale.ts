/**
 * CIV-6367 (Questions, 2026-12-18): a review picture 1640 px wide was shown at 656 px, so its labels read at about 8 px.
 * A picture may be shown at most REVIEW_MAX_SHRINK times smaller than its own width. In a side-by-side pair
 * (the template's .pair) a picture is shown at most PAIR_SHOW_PX wide at a 1440-wide window; a page with
 * <main class="... stack"> puts each pair's pictures one above the other, at most STACK_SHOW_PX wide.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { reviewPageLocalFiles } from './reviewPageFiles.js';
import { withoutHtmlComments } from './reviewPictureCap.js';

export const REVIEW_MAX_SHRINK = 1.5;
/** A 1440-wide window: main's 1384 px content, two columns with a 20 px gap, less each figure's padding and border. */
export const PAIR_SHOW_PX = 656;
export const STACK_SHOW_PX = 1358;
/** Pages changed from this date on are checked (older pages are left as they were sent). */
export const REVIEW_SCALE_START = Date.parse('2026-12-18T00:00:00Z');

/** A PNG's width from its header, or null for anything else. */
export function pngWidth(bytes: Uint8Array): number | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return null;
  return ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
}

export function reviewShowWidth(html: string): number {
  return /<main\b[^>]*\bclass\s*=\s*"[^"]*\bstack\b/i.test(withoutHtmlComments(html)) ? STACK_SHOW_PX : PAIR_SHOW_PX;
}

/** The pictures a page shrinks too far, as one problem line, or null. `widthOf` reads a picture's width (tests pass their own). */
export function reviewPageScaleProblem(html: string, pageDir: string, widthOf: (file: string) => number | null = file => {
  try { return pngWidth(readFileSync(file)); } catch { return null; }
}): string | null {
  const shown = reviewShowWidth(html);
  const bad = reviewPageLocalFiles(html).images
    .map(src => ({ src, width: widthOf(join(pageDir, src)) }))
    .filter((p): p is { src: string; width: number } => p.width != null && p.width / shown > REVIEW_MAX_SHRINK);
  if (!bad.length) return null;
  return `${bad.map(p => `${p.src} is ${p.width} px wide, shown at ${shown} px (${(p.width / shown).toFixed(1)}x smaller)`).join(', ')}: `
    + `its text would be too small to read. Crop tighter, shoot at deviceScaleFactor 1, or stack the pair with <main class="fit stack">`
    + ` (pictures up to ${Math.floor(shown * REVIEW_MAX_SHRINK)} px wide fit)`;
}

/**
 * CIV-5559: a review page whose stylesheet or pictures don't load reached Ryan unstyled ("What the fuck is wrong with
 * the review pages lately"): pages built in a worktree's own _review folder link ../_template/review.css, which only
 * resolves from the shared Atlas-worktrees/_review. This lists every local file a page's <link rel="stylesheet"> and
 * <img src> name that doesn't exist, counted outside HTML comments; web, data and in-page links are skipped.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { withoutHtmlComments } from './reviewPictureCap.js';

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
}

function isLocal(href: string): boolean {
  return href !== '' && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href);
}

/** Local stylesheet and image paths a page names, as written (query and hash dropped). */
export function reviewPageLocalFiles(html: string): { stylesheets: string[]; images: string[] } {
  const body = withoutHtmlComments(html);
  const clean = (href: string) => href.replace(/[?#].*$/, '');
  const stylesheets = (body.match(/<link\b[^>]*>/gi) ?? [])
    .filter(tag => /\bstylesheet\b/i.test(attr(tag, 'rel') ?? ''))
    .map(tag => attr(tag, 'href') ?? '')
    .filter(isLocal).map(clean);
  const images = (body.match(/<img\b[^>]*>/gi) ?? [])
    .map(tag => attr(tag, 'src') ?? '')
    .filter(isLocal).map(clean);
  return { stylesheets, images };
}

/** The reason a page's files don't resolve from `pageDir`, or null when every stylesheet and picture exists. */
export function reviewPageMissingFiles(html: string, pageDir: string, exists: (path: string) => boolean = existsSync): string | null {
  const { stylesheets, images } = reviewPageLocalFiles(html);
  const missing = (paths: string[]) => paths.filter(p => {
    let decoded = p;
    try { decoded = decodeURIComponent(p); } catch { /* keep as written */ }
    return !exists(decoded.startsWith('/') ? decoded : join(pageDir, decoded));
  });
  const css = missing(stylesheets), img = missing(images);
  const parts: string[] = [];
  if (css.length) parts.push(`stylesheet not found: ${css.join(', ')} (pages live in Atlas-worktrees/_review/<id>/ so ../_template/review.css resolves)`);
  if (img.length) parts.push(`picture not found: ${img.join(', ')}`);
  return parts.length ? parts.join('; ') : null;
}

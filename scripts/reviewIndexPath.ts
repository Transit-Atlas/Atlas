/**
 * CIV-3882: review pages on the 5182 dev server live at public/_review/<name>/index.html. A link to the folder
 * (/_review/<name>/ or /_review/<name>) fell through to the app and showed Atlas's 404 page. Dev-only: the Vite
 * config's review-index middleware uses this to redirect /_review/<name> to /_review/<name>/ (so the page's relative
 * image links resolve) and to serve index.html for /_review/<name>/.
 */
import { reviewPageProblem } from './reviewPictureCap.js';

export type ReviewIndexAction = { redirect: string } | { rewrite: string } | null;

export function reviewIndexAction(url: string, hasIndex: (name: string) => boolean): ReviewIndexAction {
  const [path, query] = url.split(/\?(.*)/s);
  const m = /^\/_review\/([\w.-]+)(\/?)$/.exec(path);
  if (!m || m[1].startsWith('.') || !hasIndex(m[1])) return null;
  const suffix = query ? `?${query}` : '';
  return m[2] ? { rewrite: `/_review/${m[1]}/index.html${suffix}` } : { redirect: `/_review/${m[1]}/${suffix}` };
}

/**
 * CIV-4723: review pages now live in one shared folder (Atlas-worktrees/_review, linked as public/_review in each
 * checkout). Vite's public-file list doesn't see pages added through that link after the server starts, so the
 * middleware serves /_review/ files from the folder itself. Returns the file's path inside `dir`, or null for anything
 * outside it, a dot-file or a URL that isn't under /_review/.
 */
export function reviewFilePath(url: string, dir: string): string | null {
  const path = decodeURIComponent(url.split('?')[0]);
  const m = /^\/_review\/(.+)$/.exec(path);
  if (!m || m[1].split('/').some(part => !part || part.startsWith('.'))) return null;
  return `${dir.replace(/\/$/, '')}/${m[1]}`;
}

/** The content types review pages use; anything else goes as a download. */
export const REVIEW_CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', md: 'text/plain; charset=utf-8',
};

/**
 * CIV-5104: a review page over the picture cap (reviewPictureCap.ts) is not served, however its pictures were made: for
 * a page's index.html that fails, this returns the short page shown instead (with the reason); otherwise null. Before,
 * the cap was checked only by check:review-pages, which chats ran by hand, and over-cap pages still reached Ryan.
 */
export function reviewBlockedPage(file: string, dir: string, read: () => string, mtimeMs: number): string | null {
  const inside = file.slice(dir.replace(/\/$/, '').length + 1);
  if (!file.startsWith(dir) || !/^[\w.-]+\/index\.html$/.test(inside)) return null;
  const problem = reviewPageProblem(read(), mtimeMs);
  if (!problem) return null;
  const escaped = problem.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html><meta charset="utf-8"><title>Over the picture cap</title><p>This review page is not shown: ${escaped}</p>`;
}

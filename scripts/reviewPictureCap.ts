/**
 * CIV-4965: a review page shows at most two pictures, today and the one picture that decides the question (Ryan,
 * 2026-12-09: "why the fuck do we need ths mamy screenshots", "I dont look at 90 % of the pics"). More pass only when
 * the page carries Ryan's own ask: `Ryan asked for more: "<his words>"`, quoted. Pictures are <img>, <video> and
 * <picture> elements and CSS url() images, counted outside HTML comments.
 */
export const REVIEW_PICTURE_CAP = 2;

/** CIV-5104: Ryan's one local server (the 5182 dev server), where several states are shown live instead of in pictures. */
export const REVIEW_LIVE_PREVIEW_ORIGIN = 'http://127.0.0.1:5182';

/** Pages last changed before the cap began (2026-12-09) are left as they were sent. */
export const REVIEW_CAP_START = new Date('2026-12-09T00:00:00').getTime();

const MORE_MARKER = /Ryan asked for more:\s*["“][^"”]{3,}["”]/;

/** The page's HTML without its comments (the template's checklist lives in one). */
export function withoutHtmlComments(html: string): string {
  let kept = '';
  let at = 0;
  for (;;) {
    const start = html.indexOf('<!--', at);
    const end = start < 0 ? -1 : html.indexOf('-->', start + 4);
    if (end < 0) return kept + html.slice(at); // an unclosed comment stays as written
    kept += html.slice(at, start);
    at = end + 3;
  }
}

export function reviewPictureCount(html: string): number {
  const body = withoutHtmlComments(html);
  const tags = body.match(/<(img|video|picture)\b/gi)?.length ?? 0;
  const cssImages = body.match(/url\(\s*['"]?[^'")]+\.(png|jpe?g|gif|webp|svg)['"]?\s*\)/gi)?.length ?? 0;
  // A <picture> wraps an <img>: count the pair once.
  const pictures = body.match(/<picture\b/gi)?.length ?? 0;
  // CIV-5104: pictures a script builds (an array of file names fed to new Image() or innerHTML) have no <img> in the page
  // text, so each distinct image file the page names counts too, and the larger count wins.
  const files = new Set(body.match(/[\w./%-]+\.(?:png|jpe?g|gif|webp|avif)\b/gi)?.map(f => f.toLowerCase()) ?? []).size;
  return Math.max(tags - pictures + cssImages, files);
}

/** The reason a page fails the cap, or null when it passes. The marker counts anywhere on the page, comments included. */
export function reviewPictureProblem(html: string): string | null {
  const count = reviewPictureCount(html);
  if (count <= REVIEW_PICTURE_CAP) return null;
  if (MORE_MARKER.test(html)) return null;
  return `${count} pictures; the cap is ${REVIEW_PICTURE_CAP} (today and the deciding picture). Where several states matter, link the live preview on 5182 instead (${REVIEW_LIVE_PREVIEW_ORIGIN}/<the page, with the state in its address>) and put the other options in words. More pictures need Ryan's own ask on the page: Ryan asked for more: "<his words>"`;
}

/**
 * CIV-5104: the problem with a review page file changed at `mtimeMs`, or null. The check script and the 5182 dev server
 * both use it, so an over-cap page fails however its pictures were made, and the server shows the reason instead of it.
 */
export function reviewPageProblem(html: string, mtimeMs: number): string | null {
  return mtimeMs < REVIEW_CAP_START ? null : reviewPictureProblem(html);
}

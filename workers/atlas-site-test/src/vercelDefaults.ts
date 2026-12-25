/**
 * CIV-7223: what Vercel answers on the live site without vercel.json saying so, read side by side on December 24 (CIV-6012). The Worker gives
 * the same, and scripts/ops/site-compare.ts checks it from here.
 */

/** On every https answer: the browser uses https by itself for two years. */
export const HSTS = 'max-age=63072000';

/** On every redirect: ask again each time. Without it a browser keeps a 301 or 308 for as long as it likes. */
export const REDIRECT_CACHE = 'public, max-age=0, must-revalidate';

/** An http request's address on https, path and query kept; null when it is on https already, or on this machine (wrangler dev). */
export function httpsAddress(url: URL): string | null {
  if (url.protocol !== 'http:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) return null;
  const secure = new URL(url);
  secure.protocol = 'https:';
  return secure.href;
}

/** A file's content type with the charset Vercel adds to text and JSON. */
export const withCharset = (type: string): string => /^(text\/|application\/json)/.test(type) && !/charset=/i.test(type) ? `${type}; charset=utf-8` : type;

import { execFileSync } from 'node:child_process';
import { FEED_DOWNLOAD_MAX_BYTES } from './feedSizeLimits.js';

/** CIV-2976 D4: the one feed download's timeout (its size limit is in feedSizeLimits.ts, shared with the zip checks). */
export const FEED_DOWNLOAD_TIMEOUT_MS = 180_000;
/** CIV-7900: how long to wait before each new try when a server answers with something other than a zip, such as a web page. */
const NOT_A_ZIP_WAITS_MS = [3_000, 10_000];
const FEED_DOWNLOAD_USER_AGENT = 'atlas-frequency-map/1.0';

const tooLargeMessage = (maxBytes: number) => `feed download too large: exceeds the ${maxBytes}-byte limit`;
const isTooLarge = (error: unknown): boolean => error instanceof Error && error.message.startsWith('feed download too large');

/** Read the fetch body chunk by chunk, cancelling it the moment it passes the limit instead of holding the whole feed. */
async function downloadViaFetch(url: string, maxBytes: number, timeoutMs: number): Promise<Buffer> {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': FEED_DOWNLOAD_USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error(tooLargeMessage(maxBytes));
  if (!response.body) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(tooLargeMessage(maxBytes));
    return buf;
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* the refusal below is the answer either way */ }
      throw new Error(tooLargeMessage(maxBytes));
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, total);
}

/** curl stops itself at the same limit (--max-filesize, exit 63; maxBuffer is the same ceiling again). */
function downloadViaCurl(url: string, maxBytes: number, timeoutMs: number): Buffer {
  return execFileSync('curl', ['-fsSL', '--max-filesize', String(maxBytes), url], { maxBuffer: maxBytes, timeout: timeoutMs });
}

const isCurlTooLarge = (error: unknown): boolean => {
  const { code, status } = (error ?? {}) as { code?: string; status?: number };
  return code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || status === 63;
};

/** Whether a file starts as a zip does. The one copy (CIV-7900): the download, the extra feeds and the feed checks read it. */
export function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
}

/** The size and first few words of an answer that isn't a zip. The address's own query values (an API key) are left out: this is printed in public logs. */
function notAZipMessage(buf: Buffer, url: string): string {
  let start = buf.subarray(0, 2_000).toString('utf8');
  // Read without `new URL`, which refuses an address with no https://. Each value is hidden as written in the address and as decoded.
  const query = url.replace(/#.*/s, '').replace(/^[^?]*\??/, '');
  const values = [...query.split('&').map(pair => pair.replace(/^[^=]*=?/, '')), ...new URLSearchParams(query).values()];
  for (const value of values.filter(Boolean).sort((a, b) => b.length - a.length)) start = start.replaceAll(value, '…');
  const words = start.replace(/[^\x20-\x7e…]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return `not a zip file (${buf.length} bytes${words ? `, starting "${words}"` : ''})`;
}

/** CIV-8178: why the first try failed and whether the second got a timetable, for the caller's log. */
export interface SecondTry { why: string; worked: boolean }

/** The status or the error's code only: an error's own words can hold the address, and with it an API key. */
function failureWords(error: unknown): string {
  const { message = '', name = 'error', cause } = (error ?? {}) as { message?: string; name?: string; cause?: { code?: unknown } };
  if (/^HTTP \d+$/.test(message)) return message;
  return typeof cause?.code === 'string' ? cause.code : name;
}

/** The refresh log's line for it. The log is public, so an agency that isn't on the public site isn't named in it. */
export function secondTryLine(slug: string, isPublic: boolean, { why, worked }: SecondTry): string {
  return `\n  [second try] ${isPublic ? slug : 'an agency not on the public site'}: first try failed (${why}); second try ${worked ? 'worked' : 'failed'}\n`;
}

/** One request, falling back to curl for hosts whose TLS chain Node rejects (e.g. NFTA; curl uses the system trust store). */
async function downloadOnce(url: string, maxBytes: number, timeoutMs: number, curl: boolean, onSecondTry?: (tried: SecondTry) => void): Promise<Buffer> {
  try {
    return await downloadViaFetch(url, maxBytes, timeoutMs);
  } catch (fetchError) {
    if (isTooLarge(fetchError) || !curl) throw fetchError;
    try {
      const buf = downloadViaCurl(url, maxBytes, timeoutMs);
      onSecondTry?.({ why: failureWords(fetchError), worked: isZipBuffer(buf) });
      return buf;
    } catch (curlError) {
      onSecondTry?.({ why: failureWords(fetchError), worked: false });
      if (isCurlTooLarge(curlError)) throw new Error(tooLargeMessage(maxBytes));
      throw fetchError instanceof Error ? fetchError : new Error(String(fetchError));
    }
  }
}

/**
 * Download a GTFS zip. The one copy (CIV-2976 D4): refresh, the agency feed loader and process-gtfs all read it. Both
 * paths stop at the one size limit (feedSizeLimits.ts); an oversized feed is refused at once, with no curl retry of it.
 * CIV-7900: an answer that isn't a zip is asked for again, twice at most, then refused. An agency's server can answer
 * with a web page one moment and the timetable the next (CAT Savannah).
 * `curl: false` skips the fallback, for a caller with many downloads at once: curl holds up all of them while it runs (CIV-7360).
 * `onSecondTry` is told of each curl try (CIV-8178).
 */
export async function downloadFeedBuffer(url: string, options: { maxBytes?: number; timeoutMs?: number; curl?: boolean; waitsMs?: readonly number[]; onSecondTry?: (tried: SecondTry) => void } = {}): Promise<Buffer> {
  const maxBytes = options.maxBytes ?? FEED_DOWNLOAD_MAX_BYTES;
  const timeoutMs = options.timeoutMs ?? FEED_DOWNLOAD_TIMEOUT_MS;
  const waits = options.waitsMs ?? NOT_A_ZIP_WAITS_MS;
  for (let tries = 0; ; tries++) {
    const buf = await downloadOnce(url, maxBytes, timeoutMs, options.curl ?? true, options.onSecondTry);
    if (isZipBuffer(buf)) return buf;
    if (tries >= waits.length) throw new Error(notAZipMessage(buf, url));
    await new Promise(resolve => setTimeout(resolve, waits[tries]));
  }
}

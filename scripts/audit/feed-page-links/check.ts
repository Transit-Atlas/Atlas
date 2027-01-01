import { zipContentKey } from '../../../pipeline/feedPeek';
import { publicHttpUrl, normalizedUrl } from '../expired-feed-links/agencies';
import { LINK_CHECK_TIMEOUT_MS, MAX_REDIRECTS, MAX_ZIP_CHECK_BYTES } from '../expired-feed-links/config';
import { inspectGtfsZip } from '../expired-feed-links/gtfsZip';
import type { FetchLike } from '../expired-feed-links/types';
import type { FeedPage } from './pages';
import { CHECK_NAME, robotsRefusal } from './robots';

/** An agency's page and the timetable address Atlas reads. */
export type Watched = FeedPage & { feedUrl: string };
export interface NewLink { slug: string; page: string; link: string; ours: string; why: string }
export interface Unread { slug: string; url: string; why: string }
export interface PageResult { links: NewLink[]; unread: Unread[]; notes: string[] }

/** The site said no, or we couldn't tell whether it does: nothing more is asked of it in this run. */
class CantCheck extends Error {}

type Answer = { url: string; bytes: Buffer };
/** Reads an address only after its site's robots.txt allows it, at every redirect; each address once a run. */
export type Reader = (url: string) => Promise<Answer>;

async function capped(response: Response): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_ZIP_CHECK_BYTES) { await reader.cancel().catch(() => undefined); throw new CantCheck('the file is too large to open here'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export function makeReader(fetchImpl: FetchLike = fetch): Reader {
  const robots = new Map<string, Promise<string>>(), read = new Map<string, Promise<Answer>>(), refused = new Map<string, string>();
  const ask = async (url: string, redirect: 'manual' | 'follow') => {
    try { return await fetchImpl(url, { redirect, headers: { 'User-Agent': CHECK_NAME }, signal: AbortSignal.timeout(LINK_CHECK_TIMEOUT_MS) }); }
    catch { throw new CantCheck('the site did not answer'); }
  };
  const robotsOf = (origin: string) => {
    const known = robots.get(origin);
    if (known) return known;
    const asked = (async () => {
      const r = await ask(`${origin}/robots.txt`, 'follow');
      // No such file is no rule. Any other refusal or fault is not a yes.
      if (r.status === 404 || r.status === 410) { await r.body?.cancel().catch(() => undefined); return ''; }
      if (!r.ok) { await r.body?.cancel().catch(() => undefined); throw new CantCheck(`its robots.txt answered with HTTP ${r.status}`); }
      const text = (await capped(r)).toString('utf8');
      return /<html/i.test(text.slice(0, 3000)) ? '' : text;
    })();
    robots.set(origin, asked);
    return asked;
  };
  const go = async (start: string): Promise<Answer> => {
    let at = publicHttpUrl(start);
    for (let hop = 0; at && hop <= MAX_REDIRECTS; hop++) {
      const { origin } = new URL(at);
      const before = refused.get(origin);
      if (before) throw new CantCheck(before);
      const no = robotsRefusal(await robotsOf(origin), at);
      if (no) throw new CantCheck(no);
      const r = await ask(at, 'manual'), to = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && to) {
        await r.body?.cancel().catch(() => undefined);
        at = publicHttpUrl(new URL(to, at).href);
        continue;
      }
      if (!r.ok) {
        await r.body?.cancel().catch(() => undefined);
        const why = `it answered with HTTP ${r.status}`;
        if ([401, 403, 429].includes(r.status)) refused.set(origin, why);
        throw new CantCheck(why);
      }
      const bytes = await capped(r);
      if (!isZip(bytes) && /just a moment|verify you are human|checking your browser/i.test(bytes.subarray(0, 5000).toString('utf8'))) {
        refused.set(origin, 'it answered with a bot check');
        throw new CantCheck('it answered with a bot check');
      }
      return { url: at, bytes };
    }
    throw new CantCheck('its redirects lead nowhere we can read');
  };
  return url => {
    const key = normalizedUrl(url), known = read.get(key);
    if (known) return known;
    const asked = go(url);
    read.set(key, asked);
    return asked;
  };
}

const isZip = (b: Buffer) => b.length > 3 && b.readUInt32LE(0) === 0x04034b50;
const unescaped = (s: string) => s.replace(/&#0?38;|&amp;/g, '&').trim();

/** The timetable links on a page: every ".zip", and the one named address that isn't. */
export function timetableLinks(html: string, at: string, alsoReads?: string): string[] {
  const out = new Map<string, string>();
  for (const [, , href] of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1/gis)) {
    let url: URL;
    try { url = new URL(unescaped(href), at); } catch { continue; }
    url.hash = '';
    if (!publicHttpUrl(url.href)) continue;
    if (/\.zip$/i.test(url.pathname) || (alsoReads && normalizedUrl(url.href) === normalizedUrl(alsoReads))) out.set(normalizedUrl(url.href), url.href);
  }
  return [...out.values()];
}

const dates = (d: { start: string | null; expiry: string | null }) => `${d.start ?? 'no start date'} to ${d.expiry ?? 'no end date'}`;

/** One agency: what its page links that we don't read. A file with the same contents as ours, or an earlier one, is not new. */
export async function checkPage(a: Watched, read: Reader, today: string): Promise<PageResult> {
  const out: PageResult = { links: [], unread: [], notes: [] };
  const settled = new Map(Object.entries(a.settled ?? {}).map(([url, why]) => [normalizedUrl(url), why]));
  const cant = (url: string, e: unknown) => {
    if (!(e instanceof CantCheck)) throw e;
    out.unread.push({ slug: a.slug, url, why: e.message });
  };
  let links: string[];
  try {
    const page = await read(a.page);
    links = timetableLinks(page.bytes.toString('utf8'), page.url, a.alsoReads);
  } catch (e) { cant(a.page, e); return out; }
  if (!links.length) { out.unread.push({ slug: a.slug, url: a.page, why: 'the page no longer links a timetable file' }); return out; }
  for (const link of links) {
    if (normalizedUrl(link) === normalizedUrl(a.feedUrl)) { out.notes.push(`${a.slug}: links the file we read`); continue; }
    const known = settled.get(normalizedUrl(link));
    if (known) { out.notes.push(`${a.slug}: ${link} left aside, ${known}`); continue; }
    let theirs: Answer;
    try { theirs = await read(link); } catch (e) { cant(link, e); continue; }
    if (!isZip(theirs.bytes)) { out.unread.push({ slug: a.slug, url: link, why: 'the link is not a zip file' }); continue; }
    const add = (why: string) => out.links.push({ slug: a.slug, page: a.page, link, ours: a.feedUrl, why });
    let found: Awaited<ReturnType<typeof inspectGtfsZip>>;
    try { found = await inspectGtfsZip(theirs.bytes); } catch { out.unread.push({ slug: a.slug, url: link, why: 'the file could not be opened' }); continue; }
    if (!found.isGtfs) { out.notes.push(`${a.slug}: ${link} holds no timetable`); continue; }
    if (found.expiry && found.expiry < today) { out.notes.push(`${a.slug}: ${link} has ended (${dates(found)})`); continue; }
    let ours: Answer;
    // Our own address gone while the page links another is the case that matters most.
    try { ours = await read(a.feedUrl); } catch (e) { if (!(e instanceof CantCheck)) throw e; add(`runs ${dates(found)}; ours couldn't be read (${e.message})`); continue; }
    const key = zipContentKey(theirs.bytes);
    if (key && key === zipContentKey(ours.bytes)) { out.notes.push(`${a.slug}: ${link} is the same file as ours`); continue; }
    let old: typeof found = { isGtfs: false, start: null, expiry: null };
    try { old = await inspectGtfsZip(ours.bytes); } catch { /* ours can't be opened: say so below */ }
    // Ends no later and starts earlier, or starts no later and ends sooner: an earlier edition.
    if (found.start && old.start && found.expiry && old.expiry && found.start <= old.start && found.expiry <= old.expiry && (found.start < old.start || found.expiry < old.expiry)) {
      out.notes.push(`${a.slug}: ${link} is an earlier file (${dates(found)})`);
      continue;
    }
    add(`runs ${dates(found)}; ours ${old.isGtfs ? `runs ${dates(old)}` : 'is not a timetable file'}`);
  }
  return out;
}

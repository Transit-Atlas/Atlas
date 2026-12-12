import { todayUtcYmd } from '../../../shared/feedAvailability';
import { LINK_CHECK_TIMEOUT_MS, MAX_REDIRECTS, MAX_ZIP_CHECK_BYTES } from './config';
import { dashed } from './dates';
import { normalizedUrl, publicHttpUrl } from './agencies';
import { EntryTooLargeError, inspectGtfsZip, readCapped } from './gtfsZip';
import type { FetchLike, LinkCheck } from './types';

/**
 * Checks a suggested link without trusting the model: it must respond, and a zip must hold GTFS
 * timetable files whose service calendar reaches today or later. A feed that covers today is
 * marked verified current, with its end date; one that ended in the past is flagged. A zip over
 * the size cap is not opened, and counts as unverified. Redirects are followed by hand so that every hop is held to the public-link rule.
 */
export async function checkLink(
  url: string,
  fetchImpl: FetchLike = fetch,
  today = todayUtcYmd(),
  limits: { maxEntryBytes?: number; signal?: AbortSignal } = {},
): Promise<LinkCheck> {
  return (await checkLinkAnswer(url, fetchImpl, today, limits)).check;
}

/** The same check, with the last answer's HTTP status and where redirects left the link (CIV-4652's monthly website check). */
export async function checkLinkAnswer(
  url: string,
  fetchImpl: FetchLike = fetch,
  today = todayUtcYmd(),
  limits: { maxEntryBytes?: number; signal?: AbortSignal } = {},
): Promise<{ check: LinkCheck; httpStatus?: number; finalUrl?: string }> {
  const landed: { url: string | null; status?: number } = { url: null };
  const check = await followAndCheck(url, fetchImpl, today, limits, landed);
  return {
    check,
    ...(landed.status !== undefined ? { httpStatus: landed.status } : {}),
    ...(landed.url && normalizedUrl(landed.url) !== normalizedUrl(url) ? { finalUrl: landed.url } : {}),
  };
}

async function followAndCheck(
  url: string,
  fetchImpl: FetchLike,
  today: string,
  limits: { maxEntryBytes?: number; signal?: AbortSignal },
  landed: { url: string | null; status?: number },
): Promise<LinkCheck> {
  const signal = AbortSignal.any([AbortSignal.timeout(LINK_CHECK_TIMEOUT_MS), ...(limits.signal ? [limits.signal] : [])]);
  let response: Response;
  let current: string | null = publicHttpUrl(url);
  if (!current) return { verified: false, detail: 'the link is not a public web address' };
  try {
    for (let hop = 0; ; hop++) {
      response = await fetchImpl(current, {
        redirect: 'manual',
        headers: { 'User-Agent': 'atlas-expired-feed-link-finder/1.0' },
        signal,
      });
      const location = response.headers.get('location');
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
      await response.body?.cancel().catch(() => undefined);
      if (hop >= MAX_REDIRECTS) return { verified: false, detail: 'the link redirects too many times' };
      let next: string | null = null;
      try {
        next = publicHttpUrl(new URL(location, current).href);
      } catch {
        next = null;
      }
      if (!next) return { verified: false, detail: 'the link redirects to an address that is not a public web link' };
      current = next;
    }
    landed.url = current;
    landed.status = response.status;
  } catch {
    return { verified: false, detail: 'the link did not respond' };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return { verified: false, detail: `the link answered with HTTP ${response.status}` };
  }
  try {
    const declared = Number(response.headers.get('content-length'));
    const type = response.headers.get('content-type') ?? '';
    const claimsZip = /\.zip$/i.test(new URL(url).pathname) || /zip/i.test(type);
    const tooLarge = Number.isFinite(declared) && declared > MAX_ZIP_CHECK_BYTES;
    const body = await readCapped(response, tooLarge ? 4 : MAX_ZIP_CHECK_BYTES);
    if (!body.isZip) {
      return claimsZip
        ? { verified: false, detail: 'the link is not a zip file' }
        : { verified: true, detail: 'the link opens, but it is a web page, not a zip' };
    }
    if (!body.complete) return { verified: false, detail: 'a zip file, too large to open here' };
    const gtfs = await inspectGtfsZip(body.bytes, limits.maxEntryBytes);
    if (!gtfs.isGtfs) return { verified: false, detail: 'a zip file without timetable files' };
    if (!gtfs.expiry) return { verified: true, detail: 'a GTFS zip, end date not stated' };
    if (gtfs.expiry < today) return { verified: false, detail: `a GTFS zip, but its timetable also ended on ${dashed(gtfs.expiry)}` };
    return gtfs.start && gtfs.start > today
      ? { verified: true, detail: `a GTFS zip, not started yet, timetable runs from ${dashed(gtfs.start)} to ${dashed(gtfs.expiry)}` }
      : { verified: true, detail: `a GTFS zip, verified current, timetable runs to ${dashed(gtfs.expiry)}` };
  } catch (error) {
    if (error instanceof EntryTooLargeError) return { verified: false, detail: 'a zip file that unpacks too large to open here' };
    return { verified: false, detail: 'the file could not be read' };
  }
}

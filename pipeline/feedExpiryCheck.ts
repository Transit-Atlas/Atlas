/**
 * CIV-1223: the daily check for feeds about to run out. It picks the agencies whose recorded schedule (main or
 * supplemental feed) ends within a few days, plus every agency with a rolling feed (nextServiceDatesFeedUrls), peeks
 * each feed's end date the way refresh does (pickFeedSource for the main feed) and names only the agencies whose new
 * zip ends later than the recorded one, or whose set-aside timetable has just started (#2414). It reads and downloads only: no R2 writes, no dispatch.
 */
import { agencyTodayYmd, type SupplementalFeedMeta } from '../shared/feedAvailability.js';
import { addDaysYmd } from '../shared/ymdDates.js';
import { createHash } from 'node:crypto';
import { processConfigKey, type AgencyFeedConfig } from './agencyFeeds.js';
import { readGateApprovals, type GateApproval } from './releaseDiffOverrides.js';
import { isCountryLaunchBlocked, resolveAgencyCountry, type AgencyCountrySource } from './countryLaunchGate.js';
import { feedSetSha256, peekFeedInfo, pickFeedSource } from './feedPeek.js';
import { isZipBuffer } from './downloadFeed.js';
import { buildFeedCandidates, type FeedCandidate } from './feedSourceCandidates.js';
import { heldFeedsDue } from './futureFeedHold.js';
import { resolveFeedUrl } from './feedUrl.js';
import { isFeedExpired } from './refreshMeta.js';

export interface ExpiryCheckAgency extends AgencyCountrySource {
  slug: string;
  feedUrl?: string | null;
  mdbFeedUrl?: string | null;
  feedFallbackUrls?: string[];
  feedApiKeyEnvVar?: string;
  feedApiKeyParam?: string;
  timezone?: string | null;
  lastFeedExpiry?: string | null;
  /** The main feed's end date as refresh last peeked it (the same reading as peekFeedInfo). */
  lastPeekedExpiry?: string | null;
  supplementalFeedUrls?: string[];
  lastSupplementalFeeds?: SupplementalFeedMeta[];
  nextServiceDatesFeedUrls?: string[];
  /** A fetched timetable waits for this start date (#1144); the weekly refresh handles it. */
  heldFeedStart?: string | null;
  /** The last day a refresh looked at this agency (YYYYMMDD). */
  lastFeedCheckAt?: string | null;
  /** The zips the release gate last refused (feedSetSha256). */
  refusedFeedSha256?: string | null;
  /** CIV-5960: the agency's settings (refusalSettingsKey) when the gate refused that feed. */
  refusedConfigKey?: string | null;
}

export interface FeedToPeek {
  kind: 'main' | 'supplemental';
  /** Sources in refresh's order; a supplemental has one. */
  candidates: FeedCandidate[];
  /** The recorded end date this feed is compared against (YYYYMMDD), or null when none is recorded. */
  recorded: string | null;
}

export interface ExpiryCandidate {
  slug: string;
  reason: string;
  timezone?: string | null;
  feeds: FeedToPeek[];
  refusedFeedSha256?: string | null;
  /** #2414: its set-aside timetable has started and no refresh has run since, so refresh it whatever the peek reads. */
  heldUntried?: boolean;
}

/**
 * CIV-5960: the agency's settings a release-gate refusal depends on: what processing reads (processConfigKey), the mode
 * overrides the gate reads (shared/data/mode-overrides.json is built from them), and the gate approvals named for it
 * (config/gate-approvals.json). Refresh records it with each refusal; a merged change to any of them changes the key.
 */
export function refusalSettingsKey(agency: AgencyFeedConfig & { modeOverrides?: unknown }, approvals: GateApproval[] = readGateApprovals()): string {
  const approved = approvals.filter(a => a.slug === agency.slug).map(a => a.flag).sort();
  return createHash('sha256').update(JSON.stringify([processConfigKey(agency), agency.modeOverrides ?? null, approved])).digest('hex').slice(0, 16);
}

const later = (a: string | null | undefined, b: string | null | undefined): string | null =>
  a && b ? (a > b ? a : b) : a ?? b ?? null;

// CIV-3939: YYYYMMDD plus whole days, the one shared copy (CIV-3681); re-exported for this file's callers.
export { addDaysYmd };

/**
 * The agencies to peek today. `pending` holds recorded values not yet on main (the open weekly refresh pull request),
 * so an agency already refreshed there is compared against its newer dates and not refreshed again.
 */
export function expiringFeedCandidates(
  agencies: ExpiryCheckAgency[],
  opts: { todayYmd: string; days: number; pending?: ExpiryCheckAgency[]; approvals?: GateApproval[] },
): ExpiryCandidate[] {
  const approvals = opts.approvals ?? readGateApprovals();
  const horizon = addDaysYmd(opts.todayYmd, opts.days);
  const pendingBySlug = new Map((opts.pending ?? []).map(a => [a.slug, a]));
  const out: ExpiryCandidate[] = [];
  for (const agency of agencies) {
    if (!agency.feedUrl) continue;
    // Refresh skips these without the launch flag, so a check would pick them every day.
    if (isCountryLaunchBlocked(resolveAgencyCountry(agency), agencies)) continue;
    const pending = pendingBySlug.get(agency.slug);
    // #1144: a timetable that hasn't started is already archived and waits; refresh would only hold it again. On its
    // start date it is due, and nothing else processes it before the weekly run.
    const heldFeedStart = pending ? pending.heldFeedStart : agency.heldFeedStart;
    const heldDue = heldFeedStart ? heldFeedsDue([{ slug: agency.slug, heldFeedStart }], opts.todayYmd).length > 0 : false;
    if (heldFeedStart && !heldDue) continue;
    const mainRecorded = later(agency.lastPeekedExpiry ?? agency.lastFeedExpiry, pending?.lastPeekedExpiry ?? pending?.lastFeedExpiry);
    const supplementalRecorded = (agency.supplementalFeedUrls ?? []).map((_, i) =>
      later(agency.lastSupplementalFeeds?.[i]?.feedExpiry, pending?.lastSupplementalFeeds?.[i]?.feedExpiry));
    const reasons: string[] = [];
    if (heldDue) reasons.push(`held timetable starts ${heldFeedStart}`);
    if ((agency.nextServiceDatesFeedUrls?.length ?? 0) > 0) reasons.push('rolling feed');
    if (mainRecorded && mainRecorded <= horizon) reasons.push(`main ends ${mainRecorded}`);
    // CIV-4159: the shown timetable ending counts too. After the release gate refused a newer zip, lastPeekedExpiry holds
    // that zip's later end, so the check judged Snowmass current while its shown timetable had ended. The newer-than test
    // still compares against mainRecorded, so the refused zip (or any unchanged one) is never named again.
    else {
      const shownEnd = later(agency.lastFeedExpiry, pending?.lastFeedExpiry);
      if (shownEnd && shownEnd <= horizon) reasons.push(`shown timetable ends ${shownEnd}`);
    }
    supplementalRecorded.forEach((end, i) => { if (end && end <= horizon) reasons.push(`supplemental ${i + 1} ends ${end}`); });
    if (reasons.length === 0) continue;
    let mainCandidates: FeedCandidate[];
    try {
      const configured = resolveFeedUrl(agency.feedUrl, agency.feedApiKeyEnvVar, agency.feedApiKeyParam);
      mainCandidates = buildFeedCandidates(configured, agency.mdbFeedUrl, agency.feedFallbackUrls);
    } catch {
      // A missing API key: the supplementals can still be peeked; the main feed is left to the weekly run.
      mainCandidates = [];
    }
    const feeds: FeedToPeek[] = [];
    if (mainCandidates.length > 0) feeds.push({ kind: 'main', candidates: mainCandidates, recorded: mainRecorded });
    (agency.supplementalFeedUrls ?? []).forEach((url, i) =>
      feeds.push({ kind: 'supplemental', candidates: [{ kind: 'configured', url }], recorded: supplementalRecorded[i] }));
    const refusal = pending ?? agency;
    // CIV-5960: a refusal holds only under the settings it was refused with. Once a config fix merges (or for a refusal
    // recorded before the key was), the same zips are tried again the next day instead of waiting for the weekly refresh.
    const refusedFeedSha256 = refusal.refusedFeedSha256 && refusal.refusedConfigKey === refusalSettingsKey(agency as unknown as AgencyFeedConfig, approvals)
      ? refusal.refusedFeedSha256 : null;
    // #2414: the new timetable may end the same day as the old one, or the download may be refused; refresh then has the kept
    // copy. Once only: a run on the start date itself can still have been the day before in the agency's time zone.
    const heldUntried = heldDue && ((pending ?? agency).lastFeedCheckAt ?? '') <= heldFeedStart!;
    out.push({ slug: agency.slug, reason: reasons.join('; '), timezone: agency.timezone, feeds, ...(heldUntried ? { heldUntried } : {}), ...(refusedFeedSha256 ? { refusedFeedSha256 } : {}) });
  }
  return out;
}

export interface PeekedFeed extends FeedToPeek { peeked: string | null; url: string | null; error?: string }
export interface CheckResult { slug: string; reason: string; newer: boolean; feeds: PeekedFeed[]; refusedAgain?: boolean }

/**
 * A peeked end date counts only when it is later than a recorded one and hasn't passed: refresh skips a feed set that
 * has all ended, so an ended zip would start the same refresh every day. Nothing recorded, or nothing read, is no
 * evidence.
 */
export function feedIsNewer(peeked: string | null, recorded: string | null, expiryToday: string): boolean {
  return peeked != null && recorded != null && peeked > recorded && !isFeedExpired(peeked, expiryToday);
}

/**
 * Peek one candidate's feeds. The main feed goes through refresh's own source choice (pickFeedSource: usable zips
 * only, an ended source gives way to a current one); a supplemental is read the way refresh loads it. The same zips
 * the release gate refused last time are not named again until a different zip appears.
 */
export async function checkCandidate(
  candidate: ExpiryCandidate,
  download: (url: string) => Promise<Buffer>,
  now: Date = new Date(),
): Promise<CheckResult> {
  const expiryToday = agencyTodayYmd({ timezone: candidate.timezone }, now);
  const feeds: PeekedFeed[] = [];
  const bufs: Buffer[] = [];
  for (const feed of candidate.feeds) {
    if (feed.kind === 'main') {
      const picked = await pickFeedSource(feed.candidates, { download, expiryToday, log: () => {} });
      if (picked.buf) bufs.push(picked.buf);
      feeds.push({
        ...feed,
        url: picked.selectedCandidate?.url ?? null,
        peeked: picked.peekedExpiry,
        ...(picked.selectedCandidate ? {} : { error: picked.firstCandidateError?.message ?? 'no usable source' }),
      });
      continue;
    }
    const url = feed.candidates[0].url;
    try {
      const buf = await download(url);
      if (!isZipBuffer(buf)) throw new Error(`not a zip file (${buf.length} bytes)`);
      bufs.push(buf);
      feeds.push({ ...feed, url, peeked: (await peekFeedInfo(buf)).feedExpiry });
    } catch (e) {
      feeds.push({ ...feed, url: null, peeked: null, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const newer = candidate.heldUntried === true || feeds.some(f => feedIsNewer(f.peeked, f.recorded, expiryToday));
  const refusedAgain = newer && candidate.refusedFeedSha256 != null && bufs.length === candidate.feeds.length
    && feedSetSha256(bufs) === candidate.refusedFeedSha256;
  return { slug: candidate.slug, reason: candidate.reason, newer: newer && !refusedAgain, feeds, ...(refusedAgain ? { refusedAgain } : {}) };
}

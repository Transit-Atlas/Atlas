import JSZip from 'jszip';
import { parseCsv } from './parseGtfs.js';

/** Short names present in a GTFS zip's routes.txt (case preserved). */
export async function routeShortNamesInGtfsZip(buf: Buffer): Promise<Set<string>> {
  const zip = await JSZip.loadAsync(buf);
  const entry = zip.file('routes.txt') ?? zip.file(
    Object.keys(zip.files).find(f => f.endsWith('/routes.txt') && !zip.files[f].dir) ?? '',
  );
  if (!entry) return new Set();
  const text = await entry.async('text');
  const rows = parseCsv<Record<string, string>>(text);
  return new Set(rows.map(r => r.route_short_name).filter(Boolean));
}

export function reconcileExcludeRouteShortNames(
  presentShortNames: Set<string>,
  excluded: string[],
): { stillNeeded: string[]; resolved: string[] } {
  const lowerPresent = new Set([...presentShortNames].map(s => s.toLowerCase()));
  const stillNeeded: string[] = [];
  const resolved: string[] = [];
  for (const sn of excluded) {
    if (lowerPresent.has(sn.toLowerCase())) stillNeeded.push(sn);
    else resolved.push(sn);
  }
  return { stillNeeded, resolved };
}

export function issueRefFromUrl(issueUrl?: string): string | null {
  const m = issueUrl?.match(/\/issues\/(\d+)/);
  return m ? `#${m[1]}` : null;
}

export type FeedVersionSnapshot = {
  lastFeedExpiry?: string | null;
  /** Uncapped expiry from the last processing run; preferred over lastFeedExpiry, which caps placeholder dates (#688). */
  lastPeekedExpiry?: string | null;
  lastFeedVersion?: string | null;
};

/**
 * True when the upstream feed differs from the last processed snapshot in index.json. refresh passes
 * contentsChanged (feedContentsChanged): when known it decides, so a corrected feed with the same end
 * date and version counts and a re-zipped copy doesn't (#1429). Without it, feed_info's end and version.
 */
export function upstreamFeedChanged(
  agency: FeedVersionSnapshot,
  peekedExpiry: string | null,
  peekedVersion: string | null,
  contentsChanged: boolean | null = null,
): boolean {
  if (contentsChanged !== null) return contentsChanged;
  const lastExpiry = agency.lastPeekedExpiry ?? agency.lastFeedExpiry;
  if (!lastExpiry && !agency.lastFeedVersion) return false;

  if (peekedExpiry && lastExpiry) {
    return peekedExpiry !== lastExpiry;
  }
  if (peekedVersion && agency.lastFeedVersion) {
    return peekedVersion !== agency.lastFeedVersion;
  }
  if (peekedExpiry && peekedExpiry !== lastExpiry) return true;
  if (peekedVersion && peekedVersion !== agency.lastFeedVersion) return true;
  return false;
}

/** Drop rider-facing override copy when a new upstream GTFS file arrives; keep excludeRouteShortNames. */
export function clearOverrideUserFacingOnFeedChange(
  agency: FeedVersionSnapshot & { issueUrl?: string; overrideNote?: string; correctionNotices?: unknown[] },
  peekedExpiry: string | null,
  peekedVersion: string | null,
  contentsChanged: boolean | null = null,
): boolean {
  const clearsIssue = Boolean(agency.issueUrl && agency.overrideNote) && !issueBacksCorrectionNotices(agency);
  if (!clearsIssue && !agency.overrideNote) return false;
  if (!upstreamFeedChanged(agency, peekedExpiry, peekedVersion, contentsChanged)) return false;
  if (clearsIssue) delete agency.issueUrl;
  delete agency.overrideNote;
  return true;
}

/**
 * CIV-4799: issueUrl goes only with the override note it backs. An agency with Atlas's own correction notes
 * (correctionNotices, CIV-1639) links their GitHub issue there (CIV-4175), and Atlas re-applies those corrections to every
 * new feed, so that link stays; so does a link with no override note beside it (GoCOMO's). The weekly refresh of
 * 2026-12-08 dropped five of them.
 */
export function issueBacksCorrectionNotices(agency: { correctionNotices?: unknown[] }): boolean {
  return Array.isArray(agency.correctionNotices) && agency.correctionNotices.length > 0;
}

export function formatOverrideUserFacingClearedLog(slug: string): string {
  return `[override] ${slug}: new upstream GTFS — cleared override note from index.json (excludeRouteShortNames kept; re-verify and restore note if override still needed)`;
}

export function formatOverrideIssueUrlClearedLog(slug: string, previousUrl: string): string {
  const issueRef = issueRefFromUrl(previousUrl) ?? 'issue link';
  return `[override] ${slug}: new upstream GTFS — cleared ${issueRef} from index.json (excludeRouteShortNames kept; re-file if override still needed)`;
}

export function formatOverrideResolvedLog(
  slug: string,
  resolved: string[],
  issueUrl?: string,
): string {
  const issueRef = issueRefFromUrl(issueUrl);
  const closeHint = issueRef
    ? ' — override may be removable; drop excludeRouteShortNames from index.json after verifying'
    : ' — override may be removable; drop excludeRouteShortNames from index.json after verifying';
  return `[override] ${slug}: ${resolved.map(s => `"${s}"`).join(', ')} no longer in upstream GTFS${closeHint}`;
}

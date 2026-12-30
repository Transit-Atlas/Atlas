/**
 * The release diff gate over a whole release (CIV-6370): every agency in the new release against the public one.
 *
 * It runs twice with the same code: before the first file is uploaded (releasePreflight.ts, on the files as built on this machine),
 * so a refusal costs no uploads, and again in publish-data-release.ts on the uploaded files, just before the pointer moves.
 * Three releases were refused after all of their files, about 51,000 each, had gone up (December 21 and 22, 2026).
 */
import { configNames } from './agencyIdentity.js';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { runWithConcurrency } from './utils.js';
import { agencyTodayYmd } from '../shared/feedAvailability.js';
import {
  applyOverrides,
  keepOnLive,
  publishServiceStart,
  buildGateReport,
  cachedSummaryReader,
  acceptRecordedCalendarSwitch,
  acceptRecordedNewPeriod,
  acceptRecordedSameSeason,
  acceptRecordedSameWeek,
  evaluateRun,
  formatGateSummary,
  type gateOverridesForRun,
  liveReleaseAgencies,
  readLiveSummary,
  summarizeArtifact,
  writeGateReport,
  type GateCandidate,
} from './releaseDiff.js';
import { lineNumber } from './publishedRouteNumber.js';
import { routeIdOfSignature } from './releaseDiffRules.js';
import { shownElsewhere, shownInRelease, type ShownOnceAgency } from './shownOnce.js';
import { releaseFileExists, type ReleaseManifest } from './releaseGuard.js';
import { readsWhereHeld } from './releaseReadsOnDisk.js';
import { pinnedFeedExpiry, type ExpiredFeedPin } from './archiveSelection.js';
import { agencyFileKey, agencyPrefixFor } from '../shared/agencyReuse.js';
import { agencyShowsPublicly, type ShowsEntry } from '../shared/agencyShows.js';

type Getter = (key: string) => Promise<string | null>;

// CIV-6671: the run's checkout is shallow, so an older commit (the live release's) is fetched once before it is read.
const fetchedRevs = new Set<string>();
export function ensureRev(rev: string): void {
  if (fetchedRevs.has(rev)) return;
  fetchedRevs.add(rev);
  try { execFileSync('git', ['cat-file', '-e', `${rev}^{commit}`], { stdio: 'ignore' }); return; } catch { /* not here yet */ }
  try { execFileSync('git', ['fetch', '--no-tags', '--depth=1', 'origin', rev], { stdio: 'ignore', timeout: 30_000 }); } catch { /* read falls back; a stalled fetch never holds the publish */ }
}
// CIV-4307 at publish: the refresh's gate passes a line that ended with the live feed (Sonoma 66X) from this feed's start
// and the live feed's expiry. Publish reads the same two: the start from the refreshed config, the live expiry from the
// config at the commit the release was built from (the refresh's checkout, before it rewrote the configs). Either one
// unknown leaves the line held, as before.
function configField(slug: string, field: string, rev?: string): string | null {
  if (rev && rev !== 'HEAD') ensureRev(rev);
  try {
    const text = rev
      ? execFileSync('git', ['show', `${rev}:config/agencies/${slug}.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      : fs.readFileSync(`config/agencies/${slug}.json`, 'utf8');
    const value = (JSON.parse(text) as Record<string, unknown>)[field];
    return typeof value === 'string' && /^\d{8}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export interface ReleaseGateRun {
  manifest: ReleaseManifest;
  /** The public pointer as read now, or null when there is none. */
  currentRelease: Partial<ReleaseManifest> | null;
  indexAgencies: Array<Record<string, unknown>>;
  /** The agencies the release is built with. */
  includedSlugs: string[];
  overrides: ReturnType<typeof gateOverridesForRun>;
  /** The public bucket's address, no trailing slash. */
  base: string;
  getPublic: Getter;
  /** Reads the new release's agency files: the bucket once they are up, or the build's own folder before that. */
  getNext: Getter;
  /** The command named in the report. */
  source: string;
}

/** The gate's answer: agencies that keep their live files (a future start), and agencies that hold the whole release. */
export async function runReleaseGate({ manifest, currentRelease, indexAgencies, includedSlugs, overrides, base, getPublic, getNext, source }: ReleaseGateRun): Promise<{ kept: string[]; keptFrom: ReleaseManifest | null; blocked: string[] }> {
  // CIV-6370: each agency from the release folder that holds it, on both sides.
  const livePrefixes = (slug: string) => (currentRelease?.agencyPrefix && currentRelease.releaseId ? [agencyPrefixFor(currentRelease as ReleaseManifest, slug)] : ['atlas']);
  const expiryBySlug = new Map(indexAgencies.map(a => [String(a.slug), (a.lastFeedExpiry as string | undefined) ?? null]));
  // An expiredFeedPin covering the exact feed the agency was built from keeps its expiry yellow, as in the reprocess gate (CIV-3090, #1889).
  const pinnedExpiryBySlug = new Map(indexAgencies.map(a => [String(a.slug), pinnedFeedExpiry(a.expiredFeedPin as ExpiredFeedPin | undefined, {
    feedVersion: (a.lastFeedVersion as string | undefined) ?? null,
    feedExpiry: (a.lastFeedExpiry as string | undefined) ?? null,
  })]));
  // CIV-6242: the refresh put an ended timetable's usual week back; its end passes here too, as that refresh recorded it.
  const usualAfterEndBySlug = new Map(indexAgencies.map(a => [String(a.slug), (a.usualWeekAfterEnd as string | undefined) ?? null]));
  console.log(`Release diff gate: comparing ${includedSlugs.length} agencies in ${manifest.releaseId} with ${currentRelease?.releaseId ?? 'atlas/<slug>.json'}...`);
  const homeOf = (entry: Record<string, unknown> | undefined) => ({ center: entry?.center, names: configNames(entry ?? {}) });
  const candidates: GateCandidate[] = await runWithConcurrency(includedSlugs.map(slug => async () => ({
    slug,
    // A snapshot missing from the new release counts as empty output.
    next: await readLiveSummary(slug, readsWhereHeld(manifest, getNext), [agencyPrefixFor(manifest, slug)]) ?? summarizeArtifact('{"features":[]}', null),
    service: {
      // CIV-6671: the first calendar service date, as the refresh's hold and gate read it; feed_info's start where none is recorded.
      start: publishServiceStart(configField(slug, 'lastServiceStart'), configField(slug, 'lastFeedStart')),
      end: expiryBySlug.get(slug) ?? null,
      // CIV-6671: read at the live release's commit first. A refresh merges its configs before it publishes, so an earlier run
      // whose publish was refused leaves main ahead of the live data (exo, Dec 21: main 20270613, live 20270103).
      liveFeedExpiry: (currentRelease?.codeVersion ? configField(slug, 'lastFeedExpiry', currentRelease.codeVersion) : null)
        ?? configField(slug, 'lastFeedExpiry', manifest.codeVersion ?? 'HEAD'),
      pinnedExpiry: pinnedExpiryBySlug.get(slug) ?? null,
      usualAfterEnd: usualAfterEndBySlug.get(slug) ?? null,
      shownElsewhere: shownElsewhere(slug, indexAgencies as unknown as ShownOnceAgency[]),
    },
    // CIV-3282: another agency's stops under this slug are held (wrong-place).
    home: homeOf(indexAgencies.find(a => a.slug === slug)),
  })), 6);
  // CIV-7883: an agency held or not built in this release has older files, which may lack a route its config says it shows.
  const linesBySlug = new Map(candidates.map(c => [c.slug, new Set(c.next.routeSignatures.map(sig => lineNumber(c.next, routeIdOfSignature(sig))))]));
  for (const { service } of candidates) if (service?.shownElsewhere) service.shownElsewhere = shownInRelease(service.shownElsewhere, slug => linesBySlug.get(slug));
  const gateFlags = acceptRecordedSameWeek(acceptRecordedCalendarSwitch(acceptRecordedNewPeriod(acceptRecordedSameSeason(await evaluateRun({
    candidates,
    getLive: cachedSummaryReader(slug => readLiveSummary(slug, readsWhereHeld(currentRelease, getPublic), livePrefixes(slug))),
    // Visible peers are the release's own agencies; hidden and staged agencies
    // (read from atlas/<slug>.json) are peers whose matches only warn.
    registry: (indexAgencies as unknown as Array<ShowsEntry & { slug: string }>).filter(a => !agencyShowsPublicly(a)),
    getHiddenLive: cachedSummaryReader(slug => readLiveSummary(slug, getPublic, ['atlas'])),
    todayYmd: slug => agencyTodayYmd(indexAgencies.find(a => a.slug === slug) as { timezone?: string } ?? {}),
    allowMissingLive: true,
    liveListed: await liveReleaseAgencies(getPublic),
  }), indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; sameSeasonMatch?: unknown }>),
    // CIV-5219: a headway-shift the refresh let through as the agency's new schedule.
    indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; newPeriodMatch?: unknown }>),
    // CIV-5547: one the refresh let through as the same file read for another week.
    indexAgencies as Array<{ slug: string; lastRefreshedAt?: unknown; calendarSwitchMatch?: unknown }>),
    // CIV-4814: a day-count drop the refresh answered by reading the live feed on the same week.
    indexAgencies as Array<{ slug: string; sameWeekDrop?: unknown }>,
    slug => candidates.find(c => c.slug === slug)?.next.counts ?? null);
  const gateResult = applyOverrides(gateFlags, overrides);
  const gateReport = buildGateReport(manifest.releaseId, source, includedSlugs, overrides, gateResult);
  console.log(formatGateSummary(gateReport, writeGateReport(gateReport)));
  // CIV-6671: an agency held only by a future-start keeps its live files (the live release's, through agencyReuse) and the rest
  // publish, as the refresh's own holds do. One with no live file to keep stays blocked.
  const { keep, blocked: stillBlocked } = keepOnLive(gateResult);
  const kept: string[] = [];
  const keptFrom = currentRelease?.releaseId && currentRelease.agencyPrefix ? currentRelease as ReleaseManifest : null;
  for (const slug of keep) {
    if (keptFrom && await releaseFileExists(`${base}/${agencyFileKey(keptFrom, slug, '')}?v=${Date.now().toString(36)}`)) kept.push(slug);
    else stillBlocked.push(slug);
  }
  return { kept, keptFrom, blocked: stillBlocked.sort() };
}

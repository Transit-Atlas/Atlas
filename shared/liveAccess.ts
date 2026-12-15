/**
 * CIV-4525: who gets Live, in one place. Every list of which agencies Live records, analyses, serves from the cloud or
 * shows on the Mac only is built here from the recorder's shards (shared/liveArchiveFeeds.ts) and each agency's `shows`
 * setting (shared/agencyShows.ts), so a reader never rebuilds one itself.
 *
 * - RECORDER_SLUGS: on the cloud recorder now, whatever their `shows` setting (Spokane included); built beside the shards
 *   in liveArchiveFeeds (livePollingConfig reads it, and this file reads livePollingConfig) and passed on from here.
 * - RECORDING_SLUGS, LIVE_ARCHIVE_SLUGS, isRecordingNow, liveFeedStatus: go by `liveAnalysis` where this code runs.
 * - MAC_ONLY_ANALYSIS_SLUGS, localOnlyLiveSlugs: shown on the Mac only (Spokane); never on a public reader.
 * - liveCloudServes: the public cloud reader's agencies; always asks as "public".
 */
import { LIVE_ARCHIVE_POSITION_FEEDS, LIVE_ARCHIVE_SHARDS, LIVE_ARCHIVE_TRIP_FEEDS, RECORDER_SLUGS, shardSlugs } from './liveArchiveFeeds.js';
import { LIVE_AGENCY_SLUGS } from './livePollingConfig.js';
import { agencyShows, showsWhereOfMode } from './agencyShows.js';

/** The recorder's own list (unfiltered; shared/liveArchiveFeeds.ts builds it from the shards, since livePollingConfig reads it too). */
export { RECORDER_SLUGS };

/**
 * The agencies being recorded now (Studio's "Recording"): every slug in a shard marked `recording`, which is a shard whose
 * Worker has a cron trigger (workers/gtfs-rt-archiver/wrangler*.toml; the test checks they agree). The others are paused.
 * CIV-2217: includes the cloud recorder's agencies, which since the v1 Workers stopped are the only ones recording.
 */
export const RECORDING_SLUGS: readonly string[] = [...new Set(
  LIVE_ARCHIVE_SHARDS.filter(s => 'recording' in s && s.recording).flatMap(shardSlugs),
)].filter(s => agencyShows(s, 'liveAnalysis')); // CIV-4071, CIV-4187: an agency whose Live analysis isn't shown here is never listed as recording.

/** Every agency Live's archivers know, each once: the v1 archive feeds and the cloud recorder (#1801: YRT, DRT and
 *  Brampton record only there, and read as "not recorded" without it). */
export const LIVE_ARCHIVE_SLUGS: readonly string[] = [...new Set([...LIVE_ARCHIVE_POSITION_FEEDS.map(f => f.slug), ...LIVE_ARCHIVE_TRIP_FEEDS.map(f => f.slug), ...RECORDER_SLUGS])].filter(s => agencyShows(s, 'liveAnalysis')); // CIV-4071, CIV-4187: an agency whose Live analysis isn't shown here stays off the list.

/**
 * CIV-4212 (Ryan picked 1 on CIV-4067, "Mac only"): the recorder's agencies whose Live analysis shows on the Mac only
 * (Spokane). The cloud builds their analysis into the private Live bucket with the rest; only the Mac's readers (the local
 * API and the local dev MCP, which read "mac") take it, while every public reader refuses them by their own setting.
 */
export const MAC_ONLY_ANALYSIS_SLUGS: readonly string[] = RECORDER_SLUGS.filter(s => agencyShows(s, 'liveAnalysis', 'mac') && !agencyShows(s, 'liveAnalysis', 'public'));

/**
 * CIV-5878 (Ryan, 2026-12-15: "we can send him a link with MCP for Live for Spokane but also static enabled anywhere"): the
 * Mac-only Live agencies one request may read, set per request by the hosted MCP from its tester link's own rows
 * (link_rows with a Live kind) and nothing else. Empty by default, so every other link, the public MCP and every other
 * reader keep them out; only names on MAC_ONLY_ANALYSIS_SLUGS can ever be added.
 */
let requestLiveSlugs: () => readonly string[] = () => [];
export const useRequestLiveSlugs = (read: () => readonly string[]): void => { requestLiveSlugs = read; };
/** This request's own Mac-only Live agencies (CIV-5878), [] unless its link opens them. */
export const requestLiveExtra = (): readonly string[] => requestLiveSlugs().filter(s => MAC_ONLY_ANALYSIS_SLUGS.includes(s));
/** May this request read an agency's Live analysis: shown where this runs, or opened for this request's link (CIV-5878). */
export const liveAnalysisReadable = (slug: string): boolean => agencyShows(slug, 'liveAnalysis') || requestLiveExtra().includes(slug);
/**
 * CIV-5878: the Mac-only Live agencies a tester link's own rows open: a row whose city is the agency (its id, in
 * any case, dashes as spaces) with a Live kind ("live-now" or "live-past", shared/mcpLinks.ts). Nothing else opens them.
 */
export function linkLiveSlugs(rows: ReadonlyArray<{ city: string; kinds: readonly string[] }>): string[] {
  const norm = (t: string) => t.trim().toLowerCase().replace(/[-\s]+/g, ' ');
  return MAC_ONLY_ANALYSIS_SLUGS.filter(slug => rows.some(r => norm(r.city) === norm(slug) && r.kinds.some(k => k === 'live-now' || k === 'live-past')));
}
const RECORDING_ANYWHERE: readonly string[] = [...new Set(LIVE_ARCHIVE_SHARDS.filter(s => 'recording' in s && s.recording).flatMap(shardSlugs))];
/** LIVE_ARCHIVE_SLUGS for this request: with its link's Mac-only agencies (CIV-5878). */
export const liveArchiveSlugsNow = (): readonly string[] => { const x = requestLiveExtra().filter(s => !LIVE_ARCHIVE_SLUGS.includes(s)); return x.length ? [...LIVE_ARCHIVE_SLUGS, ...x] : LIVE_ARCHIVE_SLUGS; };
/**
 * CIV-5955: an agency on the recorder whose Live figures this request may not read (Spokane outside the Mac and its one
 * link): its answers say Live has no public figures for it, never that Live doesn't record it.
 */
export const liveHeldBack = (slug: string): boolean => RECORDER_SLUGS.includes(slug) && !liveArchiveSlugsNow().includes(slug);
/** RECORDING_SLUGS for this request: with its link's Mac-only agencies that are recording (CIV-5878). */
export const recordingSlugsNow = (): readonly string[] => { const x = requestLiveExtra().filter(s => !RECORDING_SLUGS.includes(s) && RECORDING_ANYWHERE.includes(s)); return x.length ? [...RECORDING_SLUGS, ...x] : RECORDING_SLUGS; };

/**
 * CIV-4187 (Ryan picked "1": "Show Spokane in Live on your local build only, public site unchanged"): the recorder's agencies
 * that Live's map list doesn't carry but whose `liveMap` setting shows them in this build join the map. Today that is Spokane,
 * on the Mac's dev build only ("mac"); a preview or public build gets none. The public cloud reader still refuses them, so
 * their vehicles come from the local API's read of the recorder's snapshots (liveRead's dev fallback). The app passes its
 * build's Live switch and mode (src/apps/live/liveVehicles/constants.ts LOCAL_ONLY_LIVE_SLUGS), so this file never reads
 * Vite's build flags.
 */
export const localOnlyLiveSlugs = (liveEnabled: boolean, mode: Parameters<typeof showsWhereOfMode>[0]): readonly string[] => (liveEnabled
  ? RECORDER_SLUGS.filter(slug => !LIVE_AGENCY_SLUGS.includes(slug) && agencyShows(slug, 'liveMap', showsWhereOfMode(mode)) && !agencyShows(slug, 'liveMap', 'public'))
  : []);

/**
 * CIV-2914, CIV-4076, CIV-4187: the agencies the public cloud reader answers for: the recorder's agencies (RECORDER_SLUGS)
 * whose `liveMap` setting shows publicly. The reader is public, so it asks as "public" whatever runs this code.
 */
export const liveCloudServes = (slug: string): boolean => RECORDER_SLUGS.includes(slug) && agencyShows(slug, 'liveMap', 'public');
/** Vehicles: the same list (every agency it serves is on the recorder). */
export const liveCloudServesVehicles = liveCloudServes;

/** #1810: recorded now by either recorder (RECORDING_SLUGS holds both since CIV-2217). */
export const isRecordingNow = (slug: string): boolean => RECORDING_SLUGS.includes(slug);

/** A feed's recording state, from its shards: recording when any shard carrying it records, else paused with the latest pause. */
export type LiveFeedStatus = { status: 'recording' } | { status: 'paused'; since: string; reason: string } | { status: 'not archived' };
export function liveFeedStatus(slug: string): LiveFeedStatus {
  if (!agencyShows(slug, 'liveAnalysis')) return { status: 'not archived' }; // CIV-4071, CIV-4187
  const shards = LIVE_ARCHIVE_SHARDS.filter(s => shardSlugs(s).includes(slug));
  if (shards.length === 0) return { status: 'not archived' };
  if (RECORDING_SLUGS.includes(slug)) return { status: 'recording' };
  const pauses = shards.flatMap(s => ('paused' in s ? [s.paused] : [])).sort((a, b) => b.since.localeCompare(a.since));
  return { status: 'paused', ...pauses[0] };
}

/**
 * CIV-4112: the one list of the agencies the cloud recorder (atlas.live.v2) keeps. The recorder lists in
 * shared/liveArchiveFeeds.ts (RECORDER_SLUGS, RECORDING_SLUGS, the live-v2 shard's v2Slugs) derive from it, so adding an
 * agency is one edit here. Order is the recorder's order, and the recorder records every agency in it.
 *
 * CIV-4187: where each agency's Live data shows (the Live map, its analysis) is not held here: it is the agency's `shows`
 * setting (shared/agencyShows.ts, places liveMap and liveAnalysis), read through agencyShows.
 *
 * The polled routes (LIVE_POLLING_ROUTES) are per-route settings, not per-agency, so they stay in shared/livePollingConfig.ts.
 * No imports, so the Workers can bundle it.
 */
export const LIVE_AGENCIES = {
  hamilton: {},
  ttc: {},
  kingston: {},
  mbta: {},
  yrt: {},
  drt: {},
  brampton: {},
  burlington: {},
  edmonton: {},
  halifax: {},
  sfmta: {},
  spokane: {},
  // CIV-5313 (Ryan, 2026-12-12: "Yes start recording GRT and miway"): recorded only; their Live map place is nowhere.
  grt: {},
  miway: {},
} as const;

/**
 * Release diff gate: compare every agency's new output with what is live
 * before anything is published, and refuse on red flags (#615, #616, #655, #658).
 *
 * Runs in refresh, reprocess-derived-artifacts --write and publish-data-release
 * (so also refresh-release) before any R2 write. Everything here is pure except
 * the report writer, so the rules can be tested without R2.
 *
 * Flags (see docs/operations/DATA_REPROCESSING.md § Release diff gate):
 *   red    drop          more than MAX_DROP_FRACTION of live routes, stops or stop points lost (the shared drop guard)
 *   red    ordinary-drop the live map shows a holiday or break week, and the file's ordinary weeks have far fewer departures than live's did (CIV-6050)
 *   red    stacked-timetables  timetables that normally replace each other all run on the dates read, and a figure moves with them
 *                        (CIV-6325); yellow when none does, or nothing is live to compare with
 *   red    empty         live had routes, the new output has none
 *   red    mode-lost     a mode present live (e.g. Commuter Rail) is missing from the new output
 *   red    duplicate     route output identical or near-identical to a different agency's
 *   red    headway-shift the weekday headway halves or doubles on a large share of the routes
 *   red    headway-lost  at least HEADWAY_LOST_RED_SHARE of the live weekday route/directions
 *                        with a headway still run on weekdays but have no headway now (#710)
 *   red    expired       the new output's service has already ended (output changed)
 *   yellow expired       service has ended, but the output is unchanged from live
 *   yellow headway-shift a smaller share of routes halves or doubles
 *   yellow route-shift   any single route's weekday tier moves 2+ steps or its headway
 *                        halves or doubles, whatever the agency's size (#707); not
 *                        reported when headway-shift already fires for the agency.
 *                        Also lists routes live ran only on weekends that now run
 *                        on weekdays (#714), which that comparison never reaches
 *   yellow headway-lost  a smaller share of route/directions lose their weekday headway
 *   red    day-lost      a day type (Weekday, Saturday, Sunday) with route lines live has none now
 *   yellow day-shrunk    a day type's route lines fall below DAY_SHRUNK_RATIO of live (live >= DAY_SHRUNK_MIN_LIVE)
 *   red    weekday-empty the feed's calendar lists weekday service but no trip in it runs on a weekday, whatever is live
 *                        (CIV-6258); yellow when the live data has no weekdays either
 *   red    future-start  service does not start until a future date while the live data's
 *                        feed still runs (service.liveFeedExpiry >= today, #1144)
 *   yellow future-start  the same with no running live feed, or no live expiry given
 *   yellow placeholder-expiry the calendar end is more than 2 years past today,
 *                        likely a placeholder; the recorded expiry is capped
 *   red    live-missing  the live release lists the agency but its live file can't be read (CIV-7203)
 *   yellow added         no live artifact to compare with (new to the release),
 *                        or the live one predates route schema v2; no diff is taken
 *   red    wrong-place   the agency's configured center is outside the area the new stops and route line ends
 *                        cover and more than HOME_MAX_KM from every one: another agency's feed under this slug (#1982, CIV-3282)
 *   yellow wrong-place   the same, but the live data already sits there (a wrong center, or a mix-up already
 *                        live, listed by audit-agency-identity), so this run changes nothing
 *   yellow name-mismatch the feed's agency_name shares no word with any of the config's names (refresh only)
 *
 * A red flag blocks only its own agency. `--allow <slug>:<flag>` accepts one
 * reviewed flag for one agency; `--allow-drop` keeps its old meaning (accept a
 * reviewed drop for every agency in the run).
 *
 * CIV-4129: the code lives in releaseDiff*.ts modules by job; this file re-exports all of
 * them so every importer keeps reading from './releaseDiff.js'.
 */
export * from './releaseDiffRules.js';
export * from './releaseDiffSummary.js';
export * from './releaseDiffChecks.js';
export * from './releaseDiffWeek.js';
export * from './releaseDiffStacked.js';
export * from './carriedService.js';
export * from './releaseDiffEvaluate.js';
export * from './releaseDiffBaseline.js';
export * from './releaseDiffOverrides.js';

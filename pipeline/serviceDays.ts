/**
 * One reference-date model (plan: Atlas-worktrees/_reports/reference-date-plan-2026-10-26.md, stage 1).
 *
 * The pipeline today guesses one reference date per feed and reads each day type near it, with a
 * guard per feed shape that went wrong (#764, #921, #1019, #1038, #1050, #1082, CIV-469). This
 * module replaces the guess with a record of the feed and one rule for every agency:
 *
 * - buildServiceDayTable lists, for each real date from a week before the anchor to 8 weeks after
 *   it, the service_ids that run that date (plain GTFS rules) and the trips per route they carry.
 * - pickServiceWeek reads one real Monday-Sunday week from that table. Each day of the week takes
 *   the trips-per-route pattern seen on the most weeks of the service period in force, so a
 *   holiday, a bus bridge, a game day or a break week is a day that loses the vote, with no
 *   fixed window. Public holidays and the Christmas, New Year and US Thanksgiving weeks never vote (CIV-6050,
 *   service-days/publicHolidays.ts).
 *
 * Pure: no I/O, no clock (the anchor is passed in). Not wired into processing yet; nothing reads it.
 *
 * Split by job (CIV-4132) into pipeline/service-days/: days (constants, date math), anchors, types, table,
 * periods, serviceWeek, listingEnd, riderWeek. Every importer keeps reading from here.
 */
export { DAY_NAMES, WINDOW_DAYS_BEFORE, HISTORY_DAYS_BEFORE, SHORT_PERIOD_DAYS, WINDOW_WEEKS_AFTER, MIN_NEW_PERIOD_WEEKS, MIN_OLD_PERIOD_WEEKS, PERIOD_MAJORITY, MIN_VOTE_WEEKS, MIN_CYCLE_WEEKS_EACH, MIN_BLOCK_WEEKS, serviceAnchor } from './service-days/days.js';
export { firstFullWeekAnchor, MIN_WEEK_TRIP_SHARE, monthAnchor } from './service-days/anchors.js';
export type { ServiceDay, ServiceDayTable, ServiceDayTableInput } from './service-days/types.js';
export { buildServiceDayTable } from './service-days/table.js';
export { splitServicePeriods } from './service-days/periods.js';
export type { ServicePeriodSplit } from './service-days/periods.js';
export { isPublicHoliday, neverUsual } from './service-days/publicHolidays.js';
export { pickServiceWeek } from './service-days/serviceWeek.js';
export type { SkippedDate, DayVote, ServiceWeek } from './service-days/serviceWeek.js';
export { LISTING_END_TRIP_SHARE, REPLACEMENT_TRIP_SHARE, KEPT_ROUTE_TRIP_SHARE, RETURN_GAP_DAYS, MIN_RETURN_DAYS, CONTINUING_DAYS, feedVersionDate, findListingEnd } from './service-days/listingEnd.js';
export type { ListingEnd, ListingRoutes } from './service-days/listingEnd.js';
export { pickRiderWeek } from './service-days/riderWeek.js';
export type { RiderWeek } from './service-days/riderWeek.js';
export type { DayName } from './service-days/days.js';

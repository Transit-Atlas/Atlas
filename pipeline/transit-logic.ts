/**
 * transit-logic.ts — re-export barrel.
 *
 * The pipeline is split into focused modules:
 *   transit-utils.ts     — t2m, computeMedian, getModeName
 *   transit-calendar.ts  — detectReferenceDate
 *   activeServiceIds.ts  — getActiveServiceIds
 *   transit-phase1.ts    — computeRawDepartures (raw GTFS extraction)
 *   transit-phase2.ts    — applyAnalysisCriteria (determineTier: tierDeterminer.ts; computeHeadwayStats: headwayStats.ts)
 *   transit-corridors.ts — calculateCorridors
 *
 * All public exports are re-exported here so existing imports stay unchanged.
 */

export { calculateCorridors } from './transit-corridors';

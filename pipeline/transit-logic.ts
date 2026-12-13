/**
 * transit-logic.ts — re-export barrel.
 *
 * The pipeline is split into focused modules:
 *   transit-utils.ts     — t2m, m2t, computeMedian, getModeName
 *   transit-calendar.ts  — detectReferenceDate
 *   activeServiceIds.ts  — getActiveServiceIds
 *   transit-phase1.ts    — computeRawDepartures (raw GTFS extraction)
 *   transit-phase2.ts    — applyAnalysisCriteria, calculateTiers (determineTier: tierDeterminer.ts; computeHeadwayStats: headwayStats.ts)
 *   transit-corridors.ts — calculateCorridors
 *   transit-spacing.ts   — calculateStopSpacing
 *
 * All public exports are re-exported here so existing imports stay unchanged.
 */

export { t2m, m2t, computeMedian, getModeName, DAY_FIELD_MAP } from './transit-utils';
export { detectReferenceDate } from './transit-calendar';
export { getActiveServiceIds } from './activeServiceIds';
export { computeRawDepartures } from './transit-phase1';
export { applyAnalysisCriteria, calculateTiers } from './transit-phase2';
export { determineTier } from '../shared/tierDeterminer';
export { computeHeadwayStats } from './headwayStats';
export { calculateCorridors } from './transit-corridors';
export { calculateStopSpacing } from './transit-spacing';

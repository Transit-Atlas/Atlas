// Public entry for the headway readers, split by job (CIV-4130): gaps (tiers, typical gap), windows (clock minutes,
// window medians), terminal (Step 4's terminal headline), sustained (steadiness, frequent service, Overnight sparse),
// periods (period and hour readers). Every importer keeps reading from here.
export {
  TIER_RANK, headwayToTierOn, headwayToTier, typicalOfGaps,
  ALTERNATING_LONG_GAP_RATIO, ALTERNATING_MAX_GAP_RATIO, ALTERNATING_LONG_SHARE, ALTERNATING_HOLE_RATIO, ALTERNATION_MIN_GAPS,
} from './headway/gaps.js';
export * from './headway/windows.js';
export * from './headway/terminal.js';
export * from './headway/sustained.js';
export * from './headway/periods.js';
export * from './headway/lateStart.js';

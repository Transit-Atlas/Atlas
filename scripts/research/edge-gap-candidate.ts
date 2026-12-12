import { applyAnalysisCriteria } from '../../pipeline/transit-phase2';
import { EDGE_GAP_ALLOWANCE_MINUTES, determineTierWithEdgeGapAllowance } from '../../shared/tierDeterminer';
import type { AnalysisResult, RawRouteDepartures } from '../../types/gtfs';

export function applyEdgeGapCandidateCriteria(rawData: RawRouteDepartures[]): AnalysisResult[] {
  return applyAnalysisCriteria(rawData, undefined, determineTierWithEdgeGapAllowance);
}

export { EDGE_GAP_ALLOWANCE_MINUTES };

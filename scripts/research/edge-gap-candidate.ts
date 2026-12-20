import { applyAnalysisCriteria } from '../../pipeline/transit-phase2';
import { determineTierWithEdgeGapAllowance } from '../../shared/tierDeterminer';
import type { AnalysisResult, RawRouteDepartures } from '../../types/gtfs';

export function applyEdgeGapCandidateCriteria(rawData: RawRouteDepartures[]): AnalysisResult[] {
  return applyAnalysisCriteria(rawData, undefined, determineTierWithEdgeGapAllowance);
}


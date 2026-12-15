import { useMemo } from 'react';
import type { HistoryView } from '../../../shared/historyYearMap';
import type { DayType, TimePeriod } from '../../hooks/useIntervalStats';

/** The settings that decide which routes the map draws. */
export interface DrawnFilters { maxHeadway: number; day: DayType; period: TimePeriod; modes: Set<number>; agencies: Set<string> }

const ANY_MODE: Set<number> = new Set();

/**
 * CIV-6062: the settings the map draws by: the main map's own, or with History open the ones its chips show (its Frequency,
 * Day and Time), with every mode and every agency History covers, since it shows no chip for those two.
 */
export function drawnFilters(history: HistoryView | null, map: DrawnFilters, historyAgencies: Set<string>): DrawnFilters {
  return history ? { maxHeadway: history.maxHeadway, day: history.day, period: history.period, modes: ANY_MODE, agencies: historyAgencies } : map;
}

export function useDrawnFilters(history: HistoryView | null, { maxHeadway, day, period, modes, agencies }: DrawnFilters, catalog: ReadonlyArray<{ slug: string }>,
  /** The agencies History covers; null until its list loads. */ covered: readonly string[] | null): DrawnFilters {
  const historyAgencies = useMemo(() => new Set(covered ?? catalog.map(a => a.slug)), [covered, catalog]);
  return useMemo(() => drawnFilters(history, { maxHeadway, day, period, modes, agencies }, historyAgencies),
    [history, maxHeadway, day, period, modes, agencies, historyAgencies]);
}

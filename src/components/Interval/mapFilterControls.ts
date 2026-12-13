import type React from 'react';
import type { Agency } from '../../App';
import type { TimePeriod, ViewportBounds } from '../../hooks/useIntervalStats';
import type { DayType } from '../../../shared/dayTypes';
import type { NowPeriodChoice } from '../../utils/nowPeriod';

/**
 * The map's Frequency, Mode, Day, Time (with Now, CIV-4422) and Agencies controls, in one list: the top-bar FilterChips takes
 * them all, the phone FilterPanel the same names (optional there, as the Settings sheet has none of them).
 */
export interface MapFilterControls {
  maxHeadway: number;
  setMaxHeadway: (h: number) => void;
  selectedModes: Set<number>;
  setSelectedModes: React.Dispatch<React.SetStateAction<Set<number>>>;
  day: DayType;
  setDay: (d: DayType) => void;
  period: TimePeriod;
  setPeriod: (p: TimePeriod) => void;
  /** CIV-4422: the Time menu's Now choice, where the picker offers it. */
  periodNow?: NowPeriodChoice;
  agencies: Agency[];
  selectedAgencies: Set<string>;
  setSelectedAgencies: React.Dispatch<React.SetStateAction<Set<string>>>;
  bounds: ViewportBounds | null;
}

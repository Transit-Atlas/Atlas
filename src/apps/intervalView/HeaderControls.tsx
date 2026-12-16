import React from 'react';
import { createPortal } from 'react-dom';
import { useIntervalStats } from '../../hooks/useIntervalStats';
import type { ViewportBounds, TimePeriod, DayType } from '../../hooks/useIntervalStats';
import type { ContextMetric } from '../../utils/contextLayer';
import { FilterPanel } from '../../components/Interval/FilterPanel';
import { FilterChips } from '../../components/Interval/FilterChips';
import type { Agency } from '../../App';
import { ModeCollapse } from '../../components/ModeTransition';
import { type FrequentServiceFrequency, type FrequentServiceWindow } from '../../../shared/frequentService';
import { type NightServiceFrequency } from '../../../shared/nightService';
import type { IntervalProps } from './intervalProps';
import type { NowPeriodChoice } from '../../utils/nowPeriod';
import { useConnectionsBar } from './useRouteHandoffs';

/**
 * CIV-1567 (beta): the top bar's settings button, kept mounted and folded away (`ModeCollapse`) while a mode hides it.
 * The negative margin cancels the row's gap, so a folded button leaves no space behind.
 */
function SettingsFold({ hidden, children }: { hidden: boolean; children: React.ReactNode }) {
  return (
    <div className="flex -ml-2">
      <ModeCollapse open={!hidden}><div className="flex items-center pl-2">{children}</div></ModeCollapse>
    </div>
  );
}

export function HeaderControls({ headerPortalContainer, showUi, hideFilterPanel, nightServiceView, historyView, connectionsBar, studioFilters, studioPage = false, selectedModes, setSelectedModes, allAgencies, agencies, selectedAgencies, setSelectedAgenciesByUser, bounds, maxHeadway, setMaxHeadway, day, setDay, period, setPeriod, periodNow, frequentServiceView, frequentServiceDays, setFrequentServiceDays, frequentServiceFrequency, setFrequentServiceFrequency, frequentServiceWindow, setFrequentServiceWindow, nightServiceFrequency, setNightServiceFrequency, compareActive, connectionsBarControls, filterPanelProps, contextMetric, setContextMetric, isLoading, stats }: {
  /** CIV-5733: a Studio page is open: its own chips show and this row folds every chip away (still mounted). */
  studioPage?: boolean;
  headerPortalContainer: IntervalProps['headerPortalContainer'];
  showUi: boolean;
  hideFilterPanel: boolean;
  nightServiceView: boolean;
  historyView: IntervalProps['historyView'];
  connectionsBar: IntervalProps['connectionsBar'];
  studioFilters: boolean;
  selectedModes: Set<number>;
  setSelectedModes: React.Dispatch<React.SetStateAction<Set<number>>>;
  allAgencies: Agency[] | undefined;
  agencies: Agency[];
  selectedAgencies: Set<string>;
  setSelectedAgenciesByUser: React.Dispatch<React.SetStateAction<Set<string>>>;
  bounds: ViewportBounds | null;
  maxHeadway: number;
  setMaxHeadway: React.Dispatch<React.SetStateAction<number>>;
  day: DayType;
  setDay: IntervalProps['setDay'];
  period: TimePeriod;
  setPeriod: React.Dispatch<React.SetStateAction<TimePeriod>>;
  periodNow?: NowPeriodChoice;
  frequentServiceView: boolean;
  frequentServiceDays: DayType[];
  setFrequentServiceDays: IntervalProps['setFrequentServiceDays'];
  frequentServiceFrequency: FrequentServiceFrequency;
  setFrequentServiceFrequency: IntervalProps['setFrequentServiceFrequency'];
  frequentServiceWindow: FrequentServiceWindow;
  setFrequentServiceWindow: IntervalProps['setFrequentServiceWindow'];
  nightServiceFrequency: NightServiceFrequency;
  setNightServiceFrequency: IntervalProps['setNightServiceFrequency'];
  compareActive: boolean;
  connectionsBarControls: ReturnType<typeof useConnectionsBar>['connectionsBarControls'];
  filterPanelProps: Omit<React.ComponentProps<typeof FilterPanel>, 'mode' | 'contextMetric' | 'setContextMetric' | 'limitedServiceRoutes'>;
  contextMetric: ContextMetric | null;
  setContextMetric: React.Dispatch<React.SetStateAction<ContextMetric | null>>;
  isLoading: boolean;
  stats: ReturnType<typeof useIntervalStats>['stats'];
}) {
  const rowShown = !studioPage && !!(showUi || nightServiceView || historyView || connectionsBar || studioFilters);
  return (
    <>
      {headerPortalContainer && createPortal(
        <div className={`flex items-center gap-2 ${!showUi && hideFilterPanel && !nightServiceView && !historyView && !connectionsBar && !studioFilters ? 'pointer-events-none' : 'pointer-events-auto'}`}>
          {/* CIV-1567 (beta): entering Compare cross-fades the chips inside FilterChips; the row itself stays shown. */}
          {/* CIV-5733: a mode with no chips of its own (Live, Bustang) folds them all away (FilterChips' 'page' row), as a Studio
              page does, instead of fading the row out and leaving its space. */}
          <div className={`hidden sm:flex items-center gap-2 ${rowShown ? '' : 'pointer-events-none'}`}>
            {/* CIV-5733: one FilterChips for every mode (History, Compare, Studio's map, a Studio page), so CIV-1567's fold runs
                between them; a second instance or a separate chip tree remounts the row and the chips pop. */}
            <FilterChips
              maxHeadway={historyView ? historyView.view.maxHeadway : maxHeadway}
              setMaxHeadway={historyView ? (next => historyView.setView({ ...historyView.view, maxHeadway: next })) : setMaxHeadway}
              selectedModes={selectedModes}
              setSelectedModes={setSelectedModes}
              // History's own day (CIV-1425): the chip shows only behind its beta flag, and never changes the map's day.
              day={historyView ? historyView.view.day : day}
              setDay={historyView ? (nextDay => historyView.setView({ ...historyView.view, day: nextDay })) : setDay}
              period={historyView ? historyView.view.period : period}
              setPeriod={historyView ? (historyView.setPeriod ?? (next => historyView.setView({ ...historyView.view, period: next }))) : setPeriod}
              periodNow={historyView ? historyView.periodNow : periodNow}
              agencies={allAgencies ?? agencies}
              mapAgencies={agencies}
              selectedAgencies={selectedAgencies}
              setSelectedAgencies={setSelectedAgenciesByUser}
              bounds={bounds}
              researchMode={frequentServiceView}
              researchDays={frequentServiceDays}
              setResearchDays={setFrequentServiceDays}
              researchFrequency={frequentServiceFrequency}
              setResearchFrequency={setFrequentServiceFrequency}
              researchWindow={frequentServiceWindow}
              setResearchWindow={setFrequentServiceWindow}
              nightServiceMode={nightServiceView}
              nightServiceFrequency={nightServiceFrequency}
              setNightServiceFrequency={setNightServiceFrequency}
              variant={studioPage || !rowShown ? 'page' : historyView ? 'history' : studioFilters ? 'studio' : compareActive ? 'shared' : 'full'}
              historyDayPicker={historyView?.dayShown}
              connectionsBar={historyView ? null : connectionsBarControls}
            />
          </div>
          {!hideFilterPanel && (
              <FilterPanel
              mode="filters"
              {...filterPanelProps}
            />
          )}
          {/* CIV-1567 (beta): the settings button fades and folds away (History, Live...) instead of vanishing. */}
          <SettingsFold hidden={hideFilterPanel}>
              <FilterPanel
              contextMetric={contextMetric}
              setContextMetric={setContextMetric}
              {...filterPanelProps}
                limitedServiceRoutes={isLoading ? undefined : stats?.limitedServiceRoutes}
            />
            </SettingsFold>
        </div>,
        headerPortalContainer
      )}
    </>
  );
}

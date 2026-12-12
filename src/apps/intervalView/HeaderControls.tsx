import React from 'react';
import { createPortal } from 'react-dom';
import { useIntervalStats } from '../../hooks/useIntervalStats';
import type { ViewportBounds, TimePeriod, DayType } from '../../hooks/useIntervalStats';
import type { ContextMetric } from '../../utils/contextLayer';
import { FilterPanel } from '../../components/Interval/FilterPanel';
import { FilterChips } from '../../components/Interval/FilterChips';
import { TRANSITION_BASE } from '../../styles';
import type { Agency } from '../../App';
import { FEATURES } from '../../../shared/config';
import { ModeCollapse } from '../../components/ModeTransition';
import { type FrequentServiceFrequency, type FrequentServiceWindow } from '../../../shared/frequentService';
import { type NightServiceFrequency } from '../../../shared/nightService';
import type { IntervalProps } from './intervalProps';
import type { NowPeriodChoice } from '../../utils/nowPeriod';
import { useConnectionsBar } from './useRouteHandoffs';

/**
 * CIV-1567 (beta): the top bar's settings button, kept mounted and folded away (`ModeCollapse`) while a mode hides it.
 * The negative margin cancels the row's gap, so a folded button leaves no space behind. Off: a plain pass-through.
 */
function SettingsFold({ hidden, children }: { hidden: boolean; children: React.ReactNode }) {
  if (!FEATURES.modeTransitions) return <>{children}</>;
  return (
    <div className="flex -ml-2">
      <ModeCollapse open={!hidden}><div className="flex items-center pl-2">{children}</div></ModeCollapse>
    </div>
  );
}

export function HeaderControls({ headerPortalContainer, showUi, hideFilterPanel, nightServiceView, historyView, connectionsBar, studioFilters, selectedModes, setSelectedModes, allAgencies, agencies, selectedAgencies, setSelectedAgenciesByUser, bounds, maxHeadway, setMaxHeadway, day, setDay, period, setPeriod, periodNow, frequentServiceView, frequentServiceDays, setFrequentServiceDays, frequentServiceFrequency, setFrequentServiceFrequency, frequentServiceWindow, setFrequentServiceWindow, nightServiceFrequency, setNightServiceFrequency, compareActive, connectionsBarControls, filterPanelProps, contextMetric, setContextMetric, isLoading, stats }: {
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
  return (
    <>
      {headerPortalContainer && createPortal(
        <div className={`flex items-center gap-2 ${!showUi && hideFilterPanel && !nightServiceView && !historyView && !connectionsBar && !studioFilters ? 'pointer-events-none' : 'pointer-events-auto'}`}>
          {/* CIV-1567 (beta): entering Compare cross-fades the chips inside FilterChips; the row itself stays shown. */}
          <div className={`hidden sm:flex items-center gap-2 transition-opacity ${TRANSITION_BASE} ${showUi || nightServiceView || historyView || connectionsBar || studioFilters ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
            {historyView ? (
              <FilterChips
                maxHeadway={historyView.view.maxHeadway}
                setMaxHeadway={maxHeadway => historyView.setView({ ...historyView.view, maxHeadway })}
                selectedModes={selectedModes}
                setSelectedModes={setSelectedModes}
                // History's own day (CIV-1425): the chip shows only behind its beta flag, and never changes the map's day.
                day={historyView.view.day}
                setDay={nextDay => historyView.setView({ ...historyView.view, day: nextDay })}
                period={historyView.view.period}
                setPeriod={historyView.setPeriod ?? (period => historyView.setView({ ...historyView.view, period }))}
                periodNow={historyView.periodNow}
                agencies={allAgencies ?? agencies}
                selectedAgencies={selectedAgencies}
                setSelectedAgencies={setSelectedAgenciesByUser}
                bounds={bounds}
                variant="history"
                historyDayPicker={historyView.dayShown}
              />
            ) : (
            <FilterChips
              maxHeadway={maxHeadway}
              setMaxHeadway={setMaxHeadway}
              selectedModes={selectedModes}
              setSelectedModes={setSelectedModes}
              day={day}
              setDay={setDay}
              period={period}
              setPeriod={setPeriod}
              periodNow={periodNow}
              agencies={allAgencies ?? agencies}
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
              variant={studioFilters ? 'studio' : compareActive ? 'shared' : 'full'}
              connectionsBar={connectionsBarControls}
            />
            )}
          </div>
          {!hideFilterPanel && (
              <FilterPanel
              mode="filters"
              {...filterPanelProps}
            />
          )}
          {/* CIV-1567 (beta): the settings button fades and folds away (History, Live...) instead of vanishing. */}
          {(FEATURES.modeTransitions || !hideFilterPanel) && (
            <SettingsFold hidden={hideFilterPanel}>
              <FilterPanel
              contextMetric={contextMetric}
              setContextMetric={setContextMetric}
              {...filterPanelProps}
                limitedServiceRoutes={isLoading ? undefined : stats?.limitedServiceRoutes}
            />
            </SettingsFold>
          )}
        </div>,
        headerPortalContainer
      )}
    </>
  );
}

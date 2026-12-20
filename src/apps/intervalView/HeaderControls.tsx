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

export function HeaderControls({ headerPortalContainer, settingsPortalContainer, studioSettingsSections, showUi, hideFilterPanel, liveActive = false, nightServiceView, historyView, connectionsBar, studioFilters, studioPage = false, selectedModes, setSelectedModes, allAgencies, agencies, selectedAgencies, setSelectedAgenciesByUser, bounds, maxHeadway, setMaxHeadway, day, setDay, period, setPeriod, periodNow, frequentServiceView, frequentServiceDays, setFrequentServiceDays, frequentServiceFrequency, setFrequentServiceFrequency, frequentServiceWindow, setFrequentServiceWindow, nightServiceFrequency, setNightServiceFrequency, compareActive, connectionsBarControls, filterPanelProps, contextMetric, setContextMetric, isLoading, stats }: {
  /** CIV-5733: a Studio page is open: its own chips show and this row folds every chip away (still mounted). */
  studioPage?: boolean;
  headerPortalContainer: IntervalProps['headerPortalContainer'];
  settingsPortalContainer?: IntervalProps['settingsPortalContainer'];
  studioSettingsSections?: IntervalProps['studioSettingsSections'];
  showUi: boolean;
  hideFilterPanel: boolean;
  /** Live is on over the map: the gear shows App's general settings (light/dark, map key, data saver), as in Studio (CIV-3813). */
  liveActive?: boolean;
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
  // The one Settings gear, for the map and Studio alike: it used to be drawn twice (here folded away in Studio, and by
  // StudioChips inside Studio's fold slot), so leaving Studio folded one copy out and unfolded the other and the button
  // blinked. Now this one button stays put through the change (folded only in the modes that hide it at rest: Live,
  // History, Night...), and only what its menu shows changes: Studio's sections in Studio, the map's settings elsewhere.
  // Live's own gear sat under the top bar's left row, so a click never reached it and Settings never opened on Live; Live now
  // shows this one gear too, with the general settings it showed (CIV-3813).
  const studioActive = studioFilters || studioPage;
  const generalOnly = studioActive || liveActive;
  const gearShown = generalOnly || !hideFilterPanel;
  const gear = generalOnly ? (
    <FilterPanel
      lightMode={filterPanelProps.lightMode}
      setLightMode={filterPanelProps.setLightMode}
      showMapLegend={filterPanelProps.showMapLegend}
      setShowMapLegend={filterPanelProps.setShowMapLegend}
      dataSaver={filterPanelProps.dataSaver}
      setDataSaver={filterPanelProps.setDataSaver}
      extraSection={studioActive ? studioSettingsSections ?? [] : []}
    />
  ) : (
    <FilterPanel
      contextMetric={contextMetric}
      setContextMetric={setContextMetric}
      {...filterPanelProps}
      limitedServiceRoutes={isLoading ? undefined : stats?.limitedServiceRoutes}
    />
  );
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
          {/* Without the shared bar's Settings slot the gear keeps its old in-row place; App always gives the slot. */}
          {!settingsPortalContainer && (
            <SettingsFold hidden={!gearShown}>{gear}</SettingsFold>
          )}
        </div>,
        headerPortalContainer
      )}
      {/* CIV-1567 (beta): the settings button fades and folds away (History, Live...) instead of vanishing; in the
          shared slot the same button also stays through map and Studio alike. On phones Studio's chip row is hidden
          with its gear (StudioChips), so the shared gear steps aside there too, as it did in Studio before. */}
      {settingsPortalContainer && createPortal(
        <div className={studioActive ? 'max-sm:hidden' : undefined}>
          <ModeCollapse open={gearShown}><div className="flex items-center pl-2">{gear}</div></ModeCollapse>
        </div>,
        settingsPortalContainer,
      )}
    </>
  );
}

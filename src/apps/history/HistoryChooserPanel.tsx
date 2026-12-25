import React from 'react';
import { History as HistoryIcon } from 'lucide-react';
import { AGENCY_LIST_FILTERS, PILL_SCROLL_ROW } from '../../styles';
import RegionFilterPills from '../../components/RegionFilterPills';
import { SEARCH_RESULTS_PROPS } from '../../utils/searchRegion';
import Panel, { PanelTitleBar } from '../../components/ui/Panel';
import { AgencyList, AgencyListRow, AgencyRegionSection } from '../../components/ui/AgencyList';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { HISTORY_LOAD_FAILED, HISTORY_TITLE, NO_AGENCIES_MATCH, RETRY_HINT } from '../../../shared/noticeCopy';
import type { AgencyHistory } from './types';
import PageLoadState from '../../components/ui/PageLoadState';

export function HistoryChooserPanel({ chooserFrameClassName, frameStyle, historyData, historyLoadFailed, historyRegions, regionFilter, setRegionFilter, loadHistoryConfig, agenciesByRegion, agencyListNameParts, onAgencyPick }: {
  chooserFrameClassName: string;
  frameStyle: React.CSSProperties;
  historyData: AgencyHistory[] | null;
  historyLoadFailed: boolean;
  historyRegions: string[];
  regionFilter: Set<string>;
  setRegionFilter: React.Dispatch<React.SetStateAction<Set<string>>>;
  loadHistoryConfig: () => void;
  agenciesByRegion: [string, AgencyHistory[]][];
  agencyListNameParts: (slug: string, fallbackName: string) => { primary: string; secondary?: string };
  /** Opens the agency (and saves the typed search as a recent one). */
  onAgencyPick: (slug: string) => void;
}) {
  return (
        <Panel
          {...SEARCH_RESULTS_PROPS}
          sidebar
          className={`overflow-y-auto custom-scrollbar ${chooserFrameClassName}`}
          style={frameStyle}
          onMouseDown={e => e.preventDefault()}
        >
          <PanelTitleBar icon={<HistoryIcon className="w-3 h-3 text-[var(--text-dim)] shrink-0" />} title={HISTORY_TITLE} />
          {(
            <>
              {historyData !== null && !historyLoadFailed && (
                <div className={AGENCY_LIST_FILTERS}>
                  <div className={PILL_SCROLL_ROW} style={{ scrollbarWidth: 'none' }}>
                  <RegionFilterPills
                    regions={historyRegions}
                    selectedRegions={regionFilter}
                    setSelectedRegions={setRegionFilter}
                  />
                  </div>
                </div>
              )}
              {/* CIV-6163 (Ryan picked 1): the shared page load look, with its Retry button. */}
              {(historyData === null || historyLoadFailed) && (
                <PageLoadState state={historyData === null ? 'loading' : 'error'} what="history" place="panel" failed={`${HISTORY_LOAD_FAILED} ${RETRY_HINT}`} onRetry={loadHistoryConfig} />
              )}
              {historyData !== null && !historyLoadFailed && agenciesByRegion.length === 0 && (
                <PanelEmpty>{NO_AGENCIES_MATCH}</PanelEmpty>
              )}
              {agenciesByRegion.length > 0 && (
                <AgencyList>
                  {agenciesByRegion.map(([region, agencies]) => (
                    <AgencyRegionSection key={region} region={region}>
                      {agencies.map(agency => (
                        <AgencyListRow
                          key={agency.slug}
                          {...agencyListNameParts(agency.slug, agency.name)}
                          title={agency.name}
                          onClick={() => {
                            onAgencyPick(agency.slug);
                          }}
                        />
                      ))}
                    </AgencyRegionSection>
                  ))}
                </AgencyList>
              )}
            </>
          )}
        </Panel>
  );
}

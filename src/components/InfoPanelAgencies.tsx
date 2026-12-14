import type { RefObject } from 'react';
import { AGENCY_LIST_FILTERS, PILL_SCROLL_ROW } from '../styles';
import Pill from './ui/Pill';
import Tag from './ui/Tag';
import PanelEmpty from './ui/PanelEmpty';
import { agencyNames } from '../../shared/agencyName';
import { SEARCH_AGENCIES_PLACEHOLDER, NO_AGENCIES_MATCH, HISTORY_TAG, LIVE_TAG, clearAgencyFiltersTitle } from '../../shared/noticeCopy';
import RegionFilterPills from './RegionFilterPills';
import { AgencyList, AgencyListRow, AgencyRegionSection } from './ui/AgencyList';
import SearchBox from './ui/SearchBox';
import type { InfoPanelAgencies as AgencyState } from './useInfoPanelAgencies';

/** The About panel's Browse agencies page: the search, the Live/History/region filters and the rows by region. */
export default function InfoPanelAgencies({ list, FEATURES, searchInputRef, onAgencySelect, onClose }: {
  list: AgencyState;
  FEATURES: { live: boolean; history: boolean };
  searchInputRef: RefObject<HTMLInputElement | null>;
  onAgencySelect?: (slug: string) => void;
  onClose: () => void;
}) {
  const { query, setQuery, regionFilter, setRegionFilter, agencyFeatureFilters, setAgencyFeatureFilters, liveBySlug, historyBySlug, regionsInScope, byRegion, agencyFilterOptions } = list;
  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      <div className={AGENCY_LIST_FILTERS}>
        <SearchBox inputRef={searchInputRef} value={query} onChange={setQuery} placeholder={SEARCH_AGENCIES_PLACEHOLDER} />
        <div className={PILL_SCROLL_ROW} style={{ scrollbarWidth: 'none' }}>
          {agencyFilterOptions.map(([id, label]) => {
            const on = id === 'all' ? agencyFeatureFilters.size === 0 : agencyFeatureFilters.has(id);
            return (
              <Pill
                key={id}
                tone="glass"
                onClick={() => setAgencyFeatureFilters(current => {
                  if (id === 'all') return new Set();
                  const next = new Set(current);
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  return next;
                })}
                selected={on}
                title={id === 'all' ? clearAgencyFiltersTitle(agencyFilterOptions.filter(([f]) => f !== 'all').map(([, l]) => l)) : 'Combine with other filters'}
                className="shrink-0"
              >
                {label}
              </Pill>
            );
          })}
          {regionsInScope.length > 0 && (
            <span className="w-px h-3.5 shrink-0 bg-[var(--border-primary)] mx-0.5" aria-hidden />
          )}
          <RegionFilterPills
            regions={regionsInScope}
            selectedRegions={regionFilter}
            setSelectedRegions={setRegionFilter}
            includeAll={false}
          />
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
        {byRegion.size === 0 ? (
          <PanelEmpty>{NO_AGENCIES_MATCH}</PanelEmpty>
        ) : (
          <AgencyList>
            {[...byRegion.entries()].map(([region, list]) => (
              <AgencyRegionSection key={region} region={region}>
                {list.map(a => {
                  const hasLive = a.memberSlugs.some(slug => liveBySlug.has(slug));
                  const hasHistory = a.memberSlugs.some(slug => historyBySlug.has(slug));
                  // The active status filter already explains why these rows are present.
                  // Repeating that same status on every row makes the filter feel inactive.
                  const showLiveBadge = FEATURES.live && hasLive && !agencyFeatureFilters.has('live');
                  const showHistoryBadge = FEATURES.history && hasHistory && !agencyFeatureFilters.has('history');
                  const { primary, secondary } = agencyNames({ name: a.name, cities: a.cities, displayArea: a.displayArea, nameQualifier: a.nameQualifier }).list;
                  const listLabel = secondary ? `${primary} · ${secondary}` : primary;
                  return (
                    <AgencyListRow
                      key={a.slug}
                      primary={primary}
                      secondary={secondary}
                      title={listLabel}
                      onClick={() => { onAgencySelect?.(a.slug); onClose(); }}
                      tags={(showLiveBadge || showHistoryBadge) ? (
                        <>
                          {/* CIV-1691 (Ryan): one plain "Live" tag; no "Full live" / "Partial live" wording. */}
                          {showLiveBadge && <Tag>{LIVE_TAG}</Tag>}
                          {showHistoryBadge && <Tag>{HISTORY_TAG}</Tag>}
                        </>
                      ) : undefined}
                    />
                  );
                })}
              </AgencyRegionSection>
            ))}
          </AgencyList>
        )}
      </div>
    </div>
  );
}

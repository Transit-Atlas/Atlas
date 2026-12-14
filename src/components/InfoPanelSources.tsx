import { AGENCY_LIST_FILTERS } from '../styles';
import LinkCard from './ui/LinkCard';
import PanelEmpty from './ui/PanelEmpty';
import { feedRefreshCountdownLabel, type FeedRefreshMeta } from '../../shared/feedRefresh';
import { SEARCH_AGENCIES_PLACEHOLDER, NO_AGENCIES_MATCH, SOURCES_LEAD, SOURCES_FALLBACK, SOURCES_CREDITS_HEADING, SOURCES_ON_SCREEN_CHIP } from '../../shared/noticeCopy';
import SourceCredits from './SourceCredits';
import { PANEL_PARAGRAPH_GAP } from './ui/PanelHeader';
import SearchBox from './ui/SearchBox';
import type { View } from './infoPanelTypes';
import type { useInfoPanelSources } from './useInfoPanelSources';

/** The About panel's Schedule sources page: the search, the intro, the refresh line and the credits. */
export default function InfoPanelSources({ sources, feedRefreshMeta, setView }: {
  sources: ReturnType<typeof useInfoPanelSources>;
  feedRefreshMeta?: FeedRefreshMeta | null;
  setView: (v: View) => void;
}) {
  const { sourcesQuery, setSourcesQuery, onMapSlugs, setOnMapSlugs, shownCredits, setCreditSlug } = sources;
  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* CIV-4680 (Ryan): the search stays pinned at the top, in the Agencies list's own filter bar. */}
      <div className={AGENCY_LIST_FILTERS}>
        <SearchBox value={sourcesQuery} onChange={setSourcesQuery} placeholder={SEARCH_AGENCIES_PLACEHOLDER}
          chip={onMapSlugs ? { label: SOURCES_ON_SCREEN_CHIP, onClear: () => setOnMapSlugs(null) } : undefined} />
      </div>
      <div className={`flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 ${PANEL_PARAGRAPH_GAP}`}>
      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
        {SOURCES_LEAD}
      </p>
      {/* CIV-3119 (Ryan: "being at teh bottom of the 200 item list is not ideal"): with the intro, above the list. */}
      <p className="text-xs text-[var(--text-dim)] leading-relaxed">
        {feedRefreshCountdownLabel(feedRefreshMeta)}
      </p>
      <p className="text-xs text-[var(--text-dim)] leading-relaxed">
        {SOURCES_FALLBACK}
      </p>
      {/* CIV-4679 (Ryan picked 1): Transitland's link is gone; no agency's schedule comes from it. */}
      <LinkCard href="https://mobilitydatabase.org/"
        target="_blank"
        rel="noopener noreferrer" icon="external">Mobility Database</LinkCard>
      {/* CIV-461: each agency whose data licence requires credit, and MBTA's MassDOT credit where Live is on: one pill each. */}
      <p className="text-xs text-[var(--text-primary)] leading-relaxed">{SOURCES_CREDITS_HEADING}</p>
      {shownCredits.length === 0
        ? <PanelEmpty>{NO_AGENCIES_MATCH}</PanelEmpty>
        : <SourceCredits credits={shownCredits} onOpen={slug => { setCreditSlug(slug); setView('source-credit'); }} />}
      {/* CIV-2084: when Live's figures were built is in the Live status pill's hover now, not here. */}
      </div>
    </div>
  );
}

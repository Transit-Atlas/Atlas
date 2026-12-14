import LinkCard from './ui/LinkCard';
import { agencyNames } from '../../shared/agencyName';
import type { Agency } from '../App';
import { LATE_LIMIT_LEAD } from '../../shared/noticeCopy';
import { BUNCHING_LABEL, LATE_LABEL, STUDIO_ROUTE_PANEL_PENDING, lateOwnLimitSentence, onTimeWindowWords } from '../../shared/liveWording';
import LiveMapKey from '../apps/live/components/LiveMapKey';
import { getSavedStudioAgency } from '../utils/studioAgency';
import { agencySentenceStart } from '../../shared/agencyArticle';
import type { View } from './infoPanelTypes';

/** The About panel's Measurements page: one row per Live measure. */
export function InfoPanelMeasurements({ setView }: { setView: (v: View) => void }) {
  return (
    // #1751: Live's definitions, moved here from About's Live part; Live's Learn more opens this page.
    <div className="h-full overflow-y-auto px-5 py-4 space-y-2" data-testid="measurements">
      <LinkCard as="button" onClick={() => setView('measure-bunching')} icon="chevron">{BUNCHING_LABEL}</LinkCard>
      {/* CIV-3171 (Ryan, 2026-11-28, picked 1; "Just "Late" no Late 5+ mins I think"): Live's late key lives here, in place of
          Studio Live's bottom pill, built like the Bunching row. */}
      <LinkCard as="button" onClick={() => setView('measure-late')} icon="chevron">{LATE_LABEL}</LinkCard>
    </div>
  );
}

/** The Late page: the late key and its limit in words. */
export function InfoPanelMeasureLate({ inStudio, agencies }: { inStudio: boolean; agencies: Agency[] }) {
  // CIV-3171: the agency whose late limit the Late page shows: Studio's own (Live's Learn more opens it there).
  const lateSlug = inStudio ? getSavedStudioAgency() : null;
  const lateAgency = lateSlug ? agencies.find(a => a.slug === lateSlug) : undefined;
  const lateWindow = lateSlug ? onTimeWindowWords(lateSlug) : null;
  return (
    // CIV-3171: the key the bottom pill opened (its limit and colour steps), at Studio's agency's own limit where it
    // publishes one; then that limit in words, or the 30-second buffer sentence for Atlas's own 5½ min.
    <div className="h-full overflow-y-auto px-5 py-4 space-y-3">
      <LiveMapKey measure="late" variant="card" window={lateWindow} />
      <p className="text-xs text-[var(--text-primary)] leading-relaxed">
        {lateWindow?.onTimeWindowPublished && lateAgency ? lateOwnLimitSentence(agencySentenceStart(agencyNames({ name: lateAgency.name, cities: lateAgency.cities, displayArea: lateAgency.displayArea, nameQualifier: lateAgency.nameQualifier }).name), lateWindow) : LATE_LIMIT_LEAD}
      </p>
    </div>
  );
}

/** The Bunching page. */
export function InfoPanelMeasureBunching() {
  return (
    <div className="h-full overflow-y-auto px-5 py-4 space-y-2">
      <p className="text-xs text-[var(--text-primary)] leading-relaxed">{STUDIO_ROUTE_PANEL_PENDING.bunchingAbout()}</p>
    </div>
  );
}

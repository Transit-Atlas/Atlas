import AppLink from './ui/AppLink';
import { mailto } from '../../shared/contact';
import LinkCard from './ui/LinkCard';
import { coverageAgenciesText, coverageCountriesText } from '../../shared/atlasCoverage';
import { trackEvent } from '../lib/analytics';
import { DOCS_PAGE_TITLE, PRIVACY_SETTINGS_TITLE, FEEDBACK_LABEL, STUDIO_ABOUT_LEAD, MEASUREMENTS_TITLE } from '../../shared/noticeCopy';
import { DOCS_PATH, PRIVACY_PATH, TERMS_PATH } from '../../shared/pagePaths';
import { PAGE_NAMES } from '../../shared/pageNames';
import type { View } from './infoPanelTypes';

/** The About panel's home page: the lead, Data, Feedback and Privacy, with the footer pinned below. */
export default function InfoPanelHome({ inStudio, FEATURES, totalLiveAgencies, totalHistoryExploreAgencies, setView }: {
  inStudio: boolean;
  FEATURES: { live: boolean; history: boolean; liveReports: boolean };
  totalLiveAgencies: number;
  totalHistoryExploreAgencies: number;
  setView: (v: View) => void;
}) {
  return (
    <div className="h-full flex flex-col min-h-0">
    <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
      {inStudio ? (
        <p className="text-xs text-[var(--text-primary)] leading-relaxed">{STUDIO_ABOUT_LEAD}</p>
      ) : (
        <p className="text-xs text-[var(--text-primary)] leading-relaxed">
        A transit atlas covering agencies across {coverageCountriesText()}.
        </p>
      )}

      <div>
        <p className="text-xs font-bold text-[var(--text-muted)] mb-2">Data</p>
        {!inStudio && <p className="text-xs text-[var(--text-dim)] leading-relaxed mb-3">
          Covering {coverageAgenciesText()} transit agencies.
          {FEATURES.live && FEATURES.history && ` See live vehicle positions on ${totalLiveAgencies}, or check History on ${totalHistoryExploreAgencies}+ agencies.`}
          {FEATURES.live && !FEATURES.history && ` See live vehicle positions on ${totalLiveAgencies}.`}
          {!FEATURES.live && FEATURES.history && ` Check History on ${totalHistoryExploreAgencies}+ agencies.`}
        </p>}
        <div className="space-y-2">
          {!inStudio && <LinkCard as="button"
            onClick={() => setView('agencies')} icon="chevron">Browse agencies</LinkCard>}
          <LinkCard as="button"
            onClick={() => setView('sources')} icon="chevron">Schedule sources</LinkCard>
          {(inStudio || FEATURES.live || FEATURES.liveReports) && <LinkCard as="button"
            onClick={() => setView('measurements')} icon="chevron">{MEASUREMENTS_TITLE}</LinkCard>}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold text-[var(--text-muted)] mb-2">{FEEDBACK_LABEL}</p>
        <LinkCard href={mailto('Atlas Feedback')}
          onClick={() => { trackEvent('contact_opened'); trackEvent('feedback_opened', { source: 'info_panel' }); }} icon="mail">Contact us</LinkCard>
      </div>

      <div>
        <p className="text-xs font-bold text-[var(--text-muted)] mb-2">Privacy</p>
        <LinkCard as="button" onClick={() => window.dispatchEvent(new Event('atlas:privacy-settings'))}>{PRIVACY_SETTINGS_TITLE}</LinkCard>
      </div>

    </div>
      {/* Pinned to the panel's bottom edge, below the scrolling content. */}
      <div className="shrink-0 border-t border-[var(--border-primary)] px-5 py-3 text-xs text-[var(--text-dim)]" data-testid="info-panel-footer">
        {/* CIV-3178 (Ryan, 2026-11-28, picked 1: "when possible, this should be on one line"): one line,
            "Docs · Terms · Privacy · © 2026 Civic Minds", with no full stop; on a phone the © line wraps under the links. */}
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <AppLink to={DOCS_PATH} className="hover:text-[var(--accent)] hover:underline">{DOCS_PAGE_TITLE}</AppLink>
          <span aria-hidden="true">·</span>
          <AppLink to={TERMS_PATH} className="hover:text-[var(--accent)] hover:underline">{PAGE_NAMES.termsLink}</AppLink>
          <span aria-hidden="true">·</span>
          <AppLink to={PRIVACY_PATH} className="hover:text-[var(--accent)] hover:underline">{PAGE_NAMES.privacyLink}</AppLink>
          <span aria-hidden="true" className="max-sm:hidden">·</span>
          <span className="max-sm:basis-full whitespace-nowrap">© {new Date().getFullYear()} Civic Minds</span>
        </div>
      </div>
    </div>
  );
}

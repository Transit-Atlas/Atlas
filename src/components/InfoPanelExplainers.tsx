import { shortDate } from '../../shared/dateText';
import { mailto } from '../../shared/contact';
import LinkCard from './ui/LinkCard';
import type { Agency } from '../App';
import { trackEvent } from '../lib/analytics';
import { OutboundLink } from './OutboundLink';
import { TEMPORARY_SCHEDULE_LEAD, routeRatingLead, REPORT_A_PROBLEM, TECHNICAL_DETAILS_LABEL, betaRolloutLead, EDGE_GAP_ALLOWANCE_LEAD, EXPIRED_FEED_EXPLANATION, expiredFeedCheckHistory, expiredFeedPanelLead, EXPLAINER_LAYOUT, EXPLAINER_PIECES, type ExplainerLayoutKey, type ExplainerLink, listingEndedPanelLead, newScheduleDataLead, officialDataLead, NO_ROUTE_SHAPE_LEAD, pieceText, ROUTE_DATA_QUALITY_LEAD, WEEKDAY_VARIATION_LEAD, LATE_LIMIT_LEAD, serviceChangeLead, serviceChangeP2, serviceChangeP3After } from '../../shared/noticeCopy';
import { PANEL_PARAGRAPH_GAP } from './ui/PanelHeader';
import { LIVE_DIVERSIONS } from '../../shared/liveDashboard';
import type { HelpContext } from './InfoPanel';
import type { View } from './infoPanelTypes';

/** One explainer: its own paragraph 1, then the pieces its layout names (EXPLAINER_LAYOUT), then their links. */
function ExplainerBody({ layout, lead, p2After = '', p3After = '', helpContext }: { layout: ExplainerLayoutKey; lead: string; p2After?: string; /** Words after paragraph 3's piece (E12's stored-diversion sentences). */ p3After?: string; helpContext?: HelpContext | null }) {
  const { p2, p3 } = EXPLAINER_LAYOUT[layout];
  const last: { text: string; links?: readonly ExplainerLink[]; needsWebsite?: boolean } | null = p3 ? EXPLAINER_PIECES[p3] : null;
  const showLast = !!last && (!last.needsWebsite || !!helpContext?.websiteUrl);
  const link = (kind: ExplainerLink) => {
    if (kind === 'agency-website') return helpContext?.websiteUrl
      ? <LinkCard key={kind} as={OutboundLink} href={helpContext.websiteUrl} kind="agency_website" icon="external">Check current schedules</LinkCard>
      : null;
    // CIV-4175: under "report it below", the agency's own issue, where it has one (only the corrected-data panel is given one).
    // CIV-4648 (Ryan picked 1): issues are private now (Atlas-Internal), so only the dev build shows the link; visitors
    // keep the correction notice itself.
    if (kind === 'technical-details') return import.meta.env.DEV && helpContext?.issueUrl
      ? <LinkCard key={kind} as={OutboundLink} href={helpContext.issueUrl} kind="data_issue" icon="external">{TECHNICAL_DETAILS_LABEL}</LinkCard>
      : null;
    const data = kind === 'report-data';
    return (
      <LinkCard key={kind} href={mailto(`Atlas ${data ? 'data' : 'schedule'} feedback`)}
        onClick={() => trackEvent('feedback_opened', { source: data ? 'info_panel_data' : 'info_panel_schedule' })} icon="mail">{REPORT_A_PROBLEM}</LinkCard>
    );
  };
  return (
    <div className={`h-full overflow-y-auto px-5 py-4 ${PANEL_PARAGRAPH_GAP}`}>
      {lead && <p className="text-xs text-[var(--text-primary)] leading-relaxed">{lead}</p>}
      <p className="text-xs text-[var(--text-dim)] leading-relaxed">{[...p2.map(pieceText), p2After].filter(Boolean).join(' ')}</p>
      {showLast && <p className="text-xs text-[var(--text-dim)] leading-relaxed">{[last.text, p3After].filter(Boolean).join(' ')}</p>}
      {showLast && last.links?.map(link)}
    </div>
  );
}

/** The explainer page for the panel's view, if it is one (CIV-1061), with that explainer's own paragraph 1. */
export default function InfoPanelExplainer({ view, helpContext, agencies }: { view: View; helpContext?: HelpContext | null; agencies: Agency[] }) {
  // E12 (CIV-3478): the explainer names the agency in full ("Toronto Transit Commission"), from the agency list, never typed.
  const serviceChangeAgency = helpContext?.diversionKey ? agencies.find(a => a.slug === helpContext.diversionKey!.split('::')[0])?.name : undefined;
  return (
    <>
      {/* Explainers (CIV-1061): paragraph 1 is each one's own; paragraphs 2 and 3 are shared pieces. */}
      {view === 'outdated-schedule' && (() => {
        const checkHistory = expiredFeedCheckHistory({
          count: helpContext?.expiredFeedCheckCount,
          since: helpContext?.expiredFeedCheckSince,
        });
        return (
          // E1, N25 version (Ryan, CIV-1051): its own paragraph 1, then N2's paragraphs 2 and 3.
          <ExplainerBody
            layout={!helpContext?.listingEndedDate && helpContext?.manualFeedSource ? 'outdated-schedule-manual' : 'outdated-schedule'}
            lead={helpContext?.listingEndedDate
              ? listingEndedPanelLead(helpContext.agencyName ?? 'This agency', helpContext.listingEndedDate, helpContext.listingEnded ?? true)
              : helpContext?.agencyName ? expiredFeedPanelLead(helpContext.agencyName, helpContext.expDateStr) : EXPIRED_FEED_EXPLANATION}
            p2After={helpContext?.agencyName || helpContext?.listingEndedDate ? checkHistory : ''}
            helpContext={helpContext}
          />
        );
      })()}
      {view === 'edge-gap-allowance' && <ExplainerBody layout="edge-gap-allowance" lead={EDGE_GAP_ALLOWANCE_LEAD} helpContext={helpContext} />}
      {view === 'weekday-variation' && <ExplainerBody layout="weekday-variation" lead={WEEKDAY_VARIATION_LEAD} helpContext={helpContext} />}
      {view === 'service-change' && helpContext?.diversionKey && LIVE_DIVERSIONS[helpContext.diversionKey] && serviceChangeAgency && <ExplainerBody layout="service-change" lead={serviceChangeLead(LIVE_DIVERSIONS[helpContext.diversionKey])} p2After={serviceChangeP2(LIVE_DIVERSIONS[helpContext.diversionKey], serviceChangeAgency)} p3After={serviceChangeP3After(LIVE_DIVERSIONS[helpContext.diversionKey])} helpContext={helpContext} />}
      {view === 'temporary-schedule' && <ExplainerBody layout="temporary-schedule" lead={TEMPORARY_SCHEDULE_LEAD} helpContext={helpContext} />}
      {view === 'late-limit' && <ExplainerBody layout="late-limit" lead={LATE_LIMIT_LEAD} helpContext={helpContext} />}
      {view === 'route-rating' && helpContext?.filterNotice && <ExplainerBody layout="route-rating" lead={routeRatingLead(helpContext.filterNotice)} helpContext={helpContext} />}
      {view === 'new-schedule-data' && (
        <ExplainerBody layout="new-schedule-data" helpContext={helpContext}
          lead={helpContext?.agencyName ? newScheduleDataLead(helpContext.agencyName, shortDate(helpContext.lastRefreshedAt)) : ''} />
      )}
      {view === 'corrected-data' && (
        <ExplainerBody layout="corrected-data" helpContext={helpContext}
          lead={helpContext?.agencyName && helpContext.overrideNote ? helpContext.overrideNote : ''} />
      )}
      {view === 'beta-rollout' && (
        <ExplainerBody layout="beta-rollout" helpContext={helpContext} lead={helpContext?.agencyName ? betaRolloutLead(helpContext.agencyName) : ''} />
      )}
      {view === 'official-data' && (
        <ExplainerBody layout="official-data" helpContext={helpContext} lead={helpContext?.agencyName ? officialDataLead(helpContext.agencyName) : ''} />
      )}
      {view === 'route-data-quality' && <ExplainerBody layout="route-data-quality" lead={ROUTE_DATA_QUALITY_LEAD} helpContext={helpContext} />}
      {view === 'no-route-shape' && <ExplainerBody layout="no-route-shape" lead={NO_ROUTE_SHAPE_LEAD} helpContext={helpContext} />}
    </>
  );
}

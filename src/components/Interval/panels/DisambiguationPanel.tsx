import { BACK_PLACES } from '../../../../shared/backLinks';
import React from 'react';
import Panel, { PanelBody } from '../../ui/Panel';
import AgencyGroupHeader from '../../ui/AgencyGroupHeader';
import AgencyName from '../../ui/AgencyName';
import { CardBackLink } from '../../CardBack';
import RouteListRow from '../../RouteListRow';
import { CardReportButton, REPORT_REASON } from '../cardUi';
import { reportDetails } from '../../../utils/reportIssue';
import type { RouteLabel } from '../../../../shared/routeFacts';
import { ROUTE_CHOOSER_LABEL } from '../../../../shared/noticeCopy';

export interface DisambigRoute {
  key: string;
  shortName: string;
  /** What the row shows (route facts' label, CIV-984); the short name is only the route's identity. */
  label: RouteLabel;
  longName: string;
  agencyName: string;
  /** The agency's place, shown beside its name in the group heading ("TTC · Toronto"). */
  agencyPlace?: string;
  agencySlug?: string;
  routeType?: number;
  /** No dot where the map draws nothing for the day and period (#1246). */
  color?: string;
  /** The route lists' words for that colour, read aloud only (CIV-7391). */
  frequency?: string;
}

export interface DisambiguationPanelProps {
  disambigDetails: DisambigRoute[];
  setSelectedRoute: (r: string | null) => void;
  setDisambiguationRoutes: (routes: string[] | null) => void;
}

/** What a report from the chooser sends (CIV-932): every route it lists, then the link (its `routes=` and map view). */
export function chooserReportDetails(routes: readonly DisambigRoute[]): string {
  return reportDetails([
    '**Routes listed:**',
    ...routes.map(r => `- ${r.agencyName}: ${r.label.text} (${r.key})`),
  ]);
}

export const DisambiguationPanel: React.FC<DisambiguationPanelProps> = ({
  disambigDetails,
  setSelectedRoute,
  setDisambiguationRoutes,
}) => {
  const groups: { agencyName: string; agencyPlace?: string; routes: DisambigRoute[] }[] = [];
  for (const r of disambigDetails) {
    const last = groups[groups.length - 1];
    if (last && last.agencyName === r.agencyName) last.routes.push(r);
    else groups.push({ agencyName: r.agencyName, agencyPlace: r.agencyPlace, routes: [r] });
  }

  return (
    // The shared card panel (CIV-971): its header stays put and only the routes scroll.
    <Panel sidebarSurface enter data-report-anchor="true" className="max-h-[380px]">
      {/* Nothing comes before the chooser, so its back link closes it (CIV-929). The report flag sits on the
          same line (CIV-932); its negative margin keeps the line its old height. */}
      <div className="shrink-0 px-4 pt-4 flex items-start justify-between gap-2">
        <CardBackLink onClick={() => setDisambiguationRoutes(null)}>{BACK_PLACES.map}</CardBackLink>
        <div className="-my-1">
          <CardReportButton
            title={ROUTE_CHOOSER_LABEL}
            details={chooserReportDetails(disambigDetails)}
            excludeReasons={[REPORT_REASON.stop]}
          />
        </div>
      </div>
      <PanelBody>
        {groups.map(g => (
          <div key={g.agencyName}>
            {g.agencyName && (
              <AgencyGroupHeader rule="none">
                <AgencyName primary={g.agencyName} secondary={g.agencyPlace} />
              </AgencyGroupHeader>
            )}
            {g.routes.map(r => {
              const label = r.label;
              return (
                <RouteListRow
                  key={r.key}
                  shortName={label.primary}
                  name={label.secondary}
                  dotColor={r.color}
                  right={r.frequency && <span className="sr-only">{r.frequency}</span>}
                  onClick={() => { setSelectedRoute(r.key); setDisambiguationRoutes(null); }}
                />
              );
            })}
          </div>
        ))}
      </PanelBody>
    </Panel>
  );
};

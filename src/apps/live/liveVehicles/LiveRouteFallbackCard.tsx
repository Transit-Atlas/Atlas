import type { ReactNode } from 'react';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';
import { CardBackLink } from '../../../components/CardBack';
import { CardReportButton, SidebarCardHeaderBlock, SidebarCardShell, REPORT_REASON } from '../../../components/Interval/cardUi';
import { liveReportFlagTitle, LIVE_TAB_LABEL } from '../../../../shared/noticeCopy';
import { liveRouteReportDetails } from '../components/liveReport';
import LiveStaleNote from '../components/LiveStaleNote';
import type { RouteGroup } from './types';

interface Props {
  selectedGroup: RouteGroup;
  routeCardTitle: ReactNode;
  reportAgencyName: string | null;
  hasAgencies: boolean;
  selectedAgencyName: string | null;
  selectedDirection: string | null;
  allListed: LiveVehicle[];
  onBack: () => void;
  sections: ReactNode;
}

/** The route layer hasn't loaded (or has no such route): Live's own header over the same sections. */
export function LiveRouteFallbackCard({ selectedGroup, routeCardTitle, reportAgencyName, hasAgencies, selectedAgencyName, selectedDirection, allListed, onBack, sections }: Props) {
  return (
    <SidebarCardShell>
      <SidebarCardHeaderBlock>
        {/* The same header in the direction list as on the route and vehicle cards; the back link goes up one level.
            The report flag sits beside it, as on the static route card (CIV-932). */}
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <CardBackLink
              onClick={onBack}
            >
              {/* CIV-2041 (Ryan: "1", "← Back to Live"): the list's own title, one label however the card was opened. */}
              {LIVE_TAB_LABEL}
            </CardBackLink>
            {routeCardTitle}
            <LiveStaleNote slug={selectedGroup.agencySlug} vehicles={selectedGroup.vehicles} />
          </div>
          <CardReportButton
            title={liveReportFlagTitle(reportAgencyName, hasAgencies, selectedGroup.routeShortName)}
            details={liveRouteReportDetails({ agencySlug: selectedGroup.agencySlug, agencyName: selectedAgencyName ?? selectedGroup.agencySlug, routeShortName: selectedGroup.routeShortName, direction: selectedDirection, vehicles: allListed })}
            showLiveReason
            excludeReasons={[REPORT_REASON.stop]}
          />
        </div>
      </SidebarCardHeaderBlock>
      {sections}
    </SidebarCardShell>
  );
}

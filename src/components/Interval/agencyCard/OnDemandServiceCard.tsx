import { forwardRef } from 'react';
import type { Agency } from '../../../App';
import type { OpenInfoFn } from '../../InfoPanel';
import type { DayType, TimePeriod } from '../../../hooks/useIntervalStats';
import { CARD_NOTICE_FOOTER, HOVER_TRANSITION } from '../../../styles';
import { SidebarReportPanel, PanelBody } from '../../ui/Panel';
import RouteRowName from '../../RouteRowName';
import { reportDetails, REPORT_DETAIL_LABELS } from '../../../utils/reportIssue';
import { isoDate } from '../../../../shared/dateText';
import { BACK_TO_MAP_LABEL, explainerFor, notOnMapYetNotice, officialDataOnlyNotice, onDemandEndsSentence, onDemandPickupSentence, ON_DEMAND_SERVICE_LABEL } from '../../../../shared/noticeCopy';
import { namedOnDemandService, onDemandCardName, resolveOnDemandLinkTarget } from '../../../utils/onDemandSelection';
import { ON_DEMAND_OFFICIAL_DATA_ONLY, type onDemandCoverageNote } from '../../../../shared/onDemandCoverage';
import { onDemandRunningNote, resolveOnDemandZone } from '../../../../shared/onDemandAvailability';
import { AgencyCardTop, AgencyDataSourceLink, SidebarCardHeader, CARD_HEADER_BLOCK, CARD_BODY_TEXT, CARD_SUMMARY, CardBodyText, CardHelpNotice, CardSectionLabel, CardReportButton, REPORT_REASON } from '../cardUi';
import { OnDemandHoursRows, onDemandZoneHoursRows } from './onDemandHours';

interface OnDemandServiceCardProps {
  agency: Agency;
  /** The agency's on-demand service area (the caller has checked it exists). */
  serviceArea: NonNullable<Agency['onDemandServiceArea']>;
  day: DayType;
  period: TimePeriod;
  agencyNamePrimary: string;
  agencyCardName: string;
  hasSource: boolean;
  coverageNote: ReturnType<typeof onDemandCoverageNote>;
  onDemandZoneId: string | null;
  sidebarLeft?: number;
  searchBarWidth?: number;
  onInfoOpen?: OpenInfoFn;
  onBackToAgency?: () => void;
  onSelectOnDemandZone?: (zoneId: string) => void;
  onClose: () => void;
}

/** The on-demand card: a zone, a separately run service, or the whole service (CIV-929). */
export const OnDemandServiceCard = forwardRef<HTMLDivElement, OnDemandServiceCardProps>(function OnDemandServiceCard({
  agency,
  serviceArea,
  day,
  period,
  agencyNamePrimary,
  agencyCardName,
  hasSource,
  coverageNote,
  onDemandZoneId,
  sidebarLeft,
  searchBarWidth,
  onInfoOpen,
  onBackToAgency,
  onSelectOnDemandZone,
  onClose,
}, ref) {
  const linkTarget = resolveOnDemandLinkTarget(serviceArea, onDemandZoneId);
  const service = linkTarget.kind === 'named-service'
    ? namedOnDemandService(serviceArea, linkTarget.serviceName, linkTarget.zoneIds)
    : serviceArea;
  const zoneName = linkTarget.kind === 'zone' ? linkTarget.zoneId : undefined;
  const zone = resolveOnDemandZone(service, zoneName);
  const pickupSentence = onDemandPickupSentence(service, zoneName);
  const runningNote = onDemandRunningNote(zone.availability, day, period);
  // A service with Friday hours but none Monday to Thursday (CyRide Moonlight, #1440): on a weekday the note would
  // read "Hours unavailable" above a Fri–Sat row, so the rows speak alone and Mon–Thu service is never claimed.
  const fridayOnlyWeekday = day === 'Weekday' && !!zone.availability?.Friday && !zone.availability.Weekday;
  // A whole service whose hours are set zone by zone (Barrie, CIV-1987) has none of its own: the note would read
  // "Hours unavailable" above its published hours, so the hours text speaks alone.
  const hoursByZoneOnly = !zoneName && !zone.availability && Object.values(service.zoneMetadata ?? {})
    .some(z => (!z.serviceName || z.serviceName === service.serviceName) && !!z.availability);
  const zoneRows = zoneName ? [] : onDemandZoneHoursRows(service);
  const backToAgency = onBackToAgency && (onDemandZoneId || !agency.onDemandOnly) ? onBackToAgency : undefined;
  // An on-demand card's report names the service, the zone and its hours as published (CIV-932), so a report about the
  // area or its hours says which one; the agency's own report says only the agency.
  const onDemandReport = (
    <CardReportButton
      title={`On-demand issue: ${onDemandCardName(serviceArea, onDemandZoneId, agencyNamePrimary)}`}
      details={reportDetails([
        [REPORT_DETAIL_LABELS.agency, agency.name],
        [ON_DEMAND_SERVICE_LABEL, zone.serviceName ?? service.serviceName ?? 'unknown'],
        ['Zone', zoneName ?? 'whole service'],
        ['Hours', zone.serviceHours ?? 'not published'],
        ['Availability', zone.availability ? JSON.stringify(zone.availability) : 'none'],
        ['Day', day],
        ['Period', period],
        [REPORT_DETAIL_LABELS.scheduleAdded, isoDate(agency.lastRefreshedAt) ?? 'unknown'],
      ])}
      excludeReasons={[REPORT_REASON.stop, REPORT_REASON.frequency, REPORT_REASON.combined]}
    />
  );
  return (
    <SidebarReportPanel ref={ref} sidebarLeft={sidebarLeft} searchBarWidth={searchBarWidth}>
      <div className={CARD_HEADER_BLOCK}>
        {backToAgency ? (
          // A zone (or a fixed-route agency's service) reads like a route card: "← Agency" back to the agency
          // card, then the bold zone name (Ryan: "the on demand should be closer to the route card").
          <div className="flex items-start gap-2">
            <SidebarCardHeader title={onDemandCardName(serviceArea, onDemandZoneId, agencyNamePrimary)} back={{ to: agencyCardName, onClick: backToAgency }} />
            {onDemandReport}
          </div>
        ) : (
          // An on-demand-only agency's whole-service card is its agency card: the shared agency card top, named
          // once, with no facts line (the "On-demand service" section label below says it) (CIV-929).
          <AgencyCardTop
            name={agencyCardName}
            place={null}
            back={{ to: BACK_TO_MAP_LABEL, onClick: onClose }}
            report={onDemandReport}
            links={hasSource ? [<AgencyDataSourceLink key="source" agency={agency} />] : []}
          />
        )}
        {/* The zone card's header has no links line, so its Source link sits under the title. */}
        {backToAgency && hasSource && (
          <p className="mt-1 text-xs"><AgencyDataSourceLink agency={agency} /></p>
        )}
      </div>
      {/* Every section sits at the body padding, the same left edge as the header. */}
      <PanelBody className="px-4 py-4 space-y-4">
        <div>
          <CardSectionLabel>{ON_DEMAND_SERVICE_LABEL}</CardSectionLabel>
          {pickupSentence && (
            <CardBodyText>{pickupSentence}</CardBodyText>
          )}
          {coverageNote?.kind === 'partly-mapped' && (
            <CardBodyText>{notOnMapYetNotice(coverageNote.missing)}</CardBodyText>
          )}
        </div>
        {/* No "Who can ride" section (CIV-1427): Atlas maps only services open to the public. */}
        {zone.tripRules && (
          <div>
            <CardSectionLabel>Trip rules</CardSectionLabel>
            <CardBodyText>{zone.tripRules}</CardBodyText>
          </div>
        )}
        <div>
          <CardSectionLabel>Service hours</CardSectionLabel>
          {zoneRows.length > 0 ? (
            // Hours set zone by zone: one row per zone, each opening that zone's card.
            <div className="-mx-2 mt-1 space-y-1" data-testid="on-demand-zone-rows">
              {zoneRows.map(row => {
                const body = (
                  <>
                    <p className="text-xs text-[var(--text-primary)] leading-snug"><RouteRowName shortName={row.zoneId} /></p>
                    {row.availability || row.serviceHours ? (
                      <OnDemandHoursRows availability={row.availability} serviceHours={row.serviceHours} day={day} className={CARD_BODY_TEXT} />
                    ) : (
                      <p className={CARD_SUMMARY}>{onDemandRunningNote(undefined, day, period)}</p>
                    )}
                  </>
                );
                return onSelectOnDemandZone ? (
                  <button
                    key={row.zoneId}
                    type="button"
                    onClick={() => onSelectOnDemandZone(row.zoneId)}
                    className={`block w-full rounded-md px-2 py-1 text-left ${HOVER_TRANSITION} hover:bg-[var(--bg-btn-hover)]`}
                  >
                    {body}
                  </button>
                ) : (
                  <div key={row.zoneId} className="px-2 py-1">{body}</div>
                );
              })}
            </div>
          ) : (
            <>
              {runningNote && !fridayOnlyWeekday && !hoursByZoneOnly && <CardBodyText data-testid="on-demand-running-note">{runningNote}</CardBodyText>}
              <OnDemandHoursRows
                availability={zone.availability}
                serviceHours={zone.serviceHours}
                day={day}
                className={CARD_BODY_TEXT}
              />
              {zone.availability && zone.hoursNote && (
                <CardBodyText>{zone.hoursNote}</CardBodyText>
              )}
              {/* CIV-5800: the zone's last day, with its date; none when a later zone takes over all of it (CIV-6317). */}
              {zone.lastDay && <CardBodyText data-testid="on-demand-ends">{onDemandEndsSentence(zone.serviceName, zone.lastDay)}</CardBodyText>}
            </>
          )}
        </div>
        {/* N131 (CIV-1978): stops from the agency's official data only, at the card's foot like the other card notices. */}
        {ON_DEMAND_OFFICIAL_DATA_ONLY.has(agency.slug) && (
          <div className={CARD_NOTICE_FOOTER}>
            <CardHelpNotice
              message={officialDataOnlyNotice(agency.name)}
              onLearnMore={onInfoOpen ? () => onInfoOpen('about', { helpTopic: explainerFor('N131'), agencyName: agency.name, websiteUrl: agency.websiteUrl ?? undefined }) : undefined}
            />
          </div>
        )}
      </PanelBody>
    </SidebarReportPanel>
  );
});

import { FEATURES } from '../../../../shared/config';
import { IRREGULAR_PERIOD_SHORT_LABEL, routeListBadgeLabel } from '../../../../shared/effectiveHeadway';
import { AGENCY_ROUTES_FAILED, NO_ROUTES_LOADED, noRoutesMatchText, noServiceOnDayNotice } from '../../../../shared/noticeCopy';
import CardRouteList from '../CardRouteList';
import type { RouteRow } from './agencyRoutes';

export function RouteListSection({
  routes,
  liveShortNames,
  onRouteSelect,
  dimmed = false,
}: {
  routes: RouteRow[];
  liveShortNames: Set<string>;
  onRouteSelect: (key: string) => void;
  dimmed?: boolean;
}) {
  const rows = routes.map(r => ({
    key: `${r.agencySlug}::${r.routeId}`,
    route: r.label,
    headway: r.headway ?? undefined,
    colorHeadway: r.colorHeadway,
    headwayLabel: routeListBadgeLabel(r),
    estimatedTimes: r.estimated,
    limited: r.limited || r.noRegular === true,
    limitedLabel: r.noRegular ? IRREGULAR_PERIOD_SHORT_LABEL : undefined,
    live: FEATURES.live && liveShortNames.has(r.shortName),
  }));
  return <CardRouteList rows={rows} onSelect={onRouteSelect} dimmed={dimmed} />;
}

/**
 * The agency card's message when no route rows show. A hidden agency's note (CIV-1060) already says why nothing
 * shows, so its card adds no second message: not the "couldn't load" error (with or without a filter on), and not the
 * no-routes text. Every other agency keeps them.
 */
export function agencyEmptyMessage({ activeFilterLabel, loadFailed, hiddenNote, noServiceToday, day }: {
  activeFilterLabel: string | null | undefined;
  loadFailed: boolean;
  hiddenNote: string | null;
  noServiceToday: boolean;
  day: string;
}): { text: string; kind?: 'error' } | null {
  if (hiddenNote) return null;
  if (activeFilterLabel) return { text: noRoutesMatchText(activeFilterLabel), ...(loadFailed ? { kind: 'error' as const } : {}) };
  if (loadFailed) return { text: AGENCY_ROUTES_FAILED, kind: 'error' };
  return { text: noServiceToday ? noServiceOnDayNotice('agency', day) : NO_ROUTES_LOADED };
}

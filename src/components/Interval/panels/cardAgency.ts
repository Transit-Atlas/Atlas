import { shortDate } from '../../../../shared/dateText';
import { agencyNames } from '../../../../shared/agencyName';
import { agencyTodayYmd } from '../../../../shared/feedAvailability';
import { listingEndHasPassed } from '../../../../shared/noticeCopy';
import { correctionNoteForRoute } from '../../../../shared/correctionNotices';
import type { Agency } from '../../../App';
import type { CurrentRouteData } from './RouteCardHeadway';

/** The route's agency slug: the route data's own, else the slug the card was opened under. The two never differ (CIV-4143 pins it); the name, report, agency click and running times all read this one. */
export function cardAgencySlug(currentRoute: Pick<CurrentRouteData, 'agencySlug'>, routeSlug: string | undefined): string | undefined {
  return currentRoute.agencySlug ?? routeSlug;
}

/** The agency facts the route card's title, notices and footer read (name, listing end, override note, feed review). */
export function cardAgencyFacts(args: {
  currentRoute: CurrentRouteData;
  routeSlug: string | undefined;
  routeAgency: Agency | undefined;
  routeIsStale: boolean;
}) {
  const { currentRoute, routeSlug, routeAgency, routeIsStale } = args;
  const agencyDisplayName = agencyNames(routeAgency?.name ?? routeSlug ?? '').name;
  // An ended timetable (N2) says more, so it wins over the listing end.
  const listingEndedDate = !routeIsStale && routeAgency?.listingEndedOn ? shortDate(routeAgency.listingEndedOn) ?? '' : '';
  const listingEnded = !!routeAgency?.listingEndedOn && listingEndHasPassed(routeAgency.listingEndedOn, agencyTodayYmd(routeAgency));
  // N5: the agency's override note when it names this route, else Atlas's own correction note for it (CIV-1639).
  const routeOverrideNote = (routeAgency?.overrideNote
    && (!routeAgency.overrideNoteRoutes?.length || routeAgency.overrideNoteRoutes.includes(currentRoute.routeShortName ?? ''))
    ? routeAgency.overrideNote
    : undefined)
    ?? correctionNoteForRoute(routeAgency?.correctionNotices, currentRoute.routeShortName, currentRoute.directions.map(d => d.routeId));
  const noticeAgency = routeAgency ? { name: routeAgency.name, feedReviewStatus: routeAgency.feedReviewStatus, overrideNote: routeAgency.overrideNote, manualFeedSource: routeAgency.manualFeedSource, timezone: routeAgency.timezone } : undefined;
  return { agencyDisplayName, listingEndedDate, listingEnded, routeOverrideNote, noticeAgency };
}

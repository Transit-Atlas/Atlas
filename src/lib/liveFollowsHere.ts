import { ATLAS_MODE } from '../../shared/config';
import { showsWhereOfMode } from '../../shared/agencyShows';
import { liveFollowsRoute } from '../../shared/livePollingConfig';

/**
 * CIV-5998: whether Live reads every vehicle of this route in this build. The browser's own answer: an agency whose Live
 * analysis shows on the Mac only (Spokane) is followed in the dev build, as the local API already says. Asked without the
 * build, shared code answers for the public site, so Spokane's cards never loaded the file their live gaps come from.
 * App code asks here, never liveFollowsRoute itself (liveFollowsHere guard).
 */
export const liveFollowsHere = (slug: string, routeShortName: string): boolean => liveFollowsRoute(slug, routeShortName, showsWhereOfMode(ATLAS_MODE));

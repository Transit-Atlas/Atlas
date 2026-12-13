import { FEATURE_ROUTES } from '../../shared/config';
import { parseStudioPath } from '../../shared/studioAgencies';
import { FREQUENCY_PATH, HISTORY_PATH, LIVE_PATH, HOME_PATH } from '../../shared/rules/paths';
import { COMPARE_PATH, type AppId } from '../../shared/appGate';

const PATH_TO_APP: Record<string, AppId> = {
  [HOME_PATH]: 'frequency',
  [FREQUENCY_PATH]: 'frequency',
  [HISTORY_PATH]: 'history',
  [LIVE_PATH]: 'live',
  // Compare's own address shows the frequency map, split in two (Interval turns Compare on from the path).
  [COMPARE_PATH]: 'frequency',
  [FEATURE_ROUTES.nightService]: 'night',
  [FEATURE_ROUTES.bustangConnections]: 'bustang',
  // Atlas Studio (CIV-1828): a view of the map, as History is; local only.
  [FEATURE_ROUTES.studio]: 'studio',
};

/** The view an address opens: its own path, or Studio's for any of Studio's paths (/studio/<page>/…, CIV-1924). */
export function appForPath(pathname: string): AppId {
  return PATH_TO_APP[pathname] ?? (parseStudioPath(pathname) ? 'studio' : 'frequency');
}

export const APP_TO_PATH: Record<AppId, string> = {
  frequency: HOME_PATH,
  history: HISTORY_PATH,
  live: LIVE_PATH,
  night: FEATURE_ROUTES.nightService,
  bustang: FEATURE_ROUTES.bustangConnections,
  studio: FEATURE_ROUTES.studio,
};

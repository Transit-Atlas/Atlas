import { COMPARE_PATH, FREQUENCY_PATH, CORRIDORS_APP_PATH, FARES_APP_PATH, HOME_PATH } from './rules/paths';
/** The map's views. 'studio' is Atlas Studio (CIV-1828), a view of the map as History is, local only. */
export type AppId = 'frequency' | 'history' | 'live' | 'night' | 'bustang' | 'studio';

interface GateFlags {
  live: boolean;
  history: boolean;
  researchApps: boolean;
  studio?: boolean;
  /** CIV-5082: the map views whose panel came from an Atlas-Editorial draft; Night or Bustang without one shows the plain map. */
  draftViews?: ReadonlySet<AppId>;
}

/** Old app URLs that no longer exist; they redirect to the frequency map. */
export const RETIRED_APP_PATHS: readonly string[] = [CORRIDORS_APP_PATH, FARES_APP_PATH];

/** True when a routed app must fall back to the frequency map. */
export function isAppGated(app: AppId, flags: GateFlags): boolean {
  return (app === 'live' && !flags.live)
    || (app === 'history' && !flags.history)
    || ((app === 'night' || app === 'bustang') && (!flags.researchApps || !flags.draftViews?.has(app)))
    || (app === 'studio' && !flags.studio);
}

/**
 * Compare's own address, like History's /apps/history. Compare is a view on the frequency map (the same
 * map, split in two), so this path renders the map with Compare on.
 */
export { COMPARE_PATH };

/** The addresses that show the plain frequency map. */
export const MAP_PATHS: readonly string[] = [HOME_PATH, FREQUENCY_PATH];

/** True when /apps/compare must fall back to the map: Compare is off in this build, or this is a phone. */
export function isCompareGated(pathname: string, compareOn: boolean): boolean {
  return pathname === COMPARE_PATH && !compareOn;
}

/**
 * What Compare does when the address moves (back and forward, or the Compare tab in Live or History going
 * straight to /apps/compare): arriving at /apps/compare turns it on, leaving /apps/compare turns it off.
 */
export function compareStepForPathChange(previous: string, next: string, compareActive: boolean): 'start' | 'exit' | null {
  if (previous === next) return null;
  if (next === COMPARE_PATH) return compareActive ? null : 'start';
  if (previous === COMPARE_PATH && compareActive) return 'exit';
  return null;
}

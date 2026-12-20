/**
 * CIV-4921: History Compare, Ryan's pick: "In History should there be compare mode too", "for like comparing times/years",
 * as the existing Compare split view with a History year on each side. Dev builds only: `?historyCompare=1` on History.
 * Without the param, and in every public, preview and beta build, History is today's single map.
 * Read once when the page loads (the lineTrial pattern, CIV-4919).
 */
import { LINK_SWITCHES, readUrlParam } from './urlSchema';
import { ATLAS_MODE, type AtlasMode } from './rules/flags';

/** Whether a page's query string asks for History Compare; false unless this is a dev build. */
export function historyCompareFrom(search: string | undefined, mode: AtlasMode = ATLAS_MODE): boolean {
  if (mode !== 'dev' || !search) return false;
  return !!readUrlParam(search, LINK_SWITCHES.historyCompare);
}

export const HISTORY_COMPARE_TRIAL: boolean = historyCompareFrom(typeof location === 'undefined' ? undefined : location.search);

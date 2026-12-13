import type { AtlasMode } from './config.js';
import { agencyShowsOf, showsWhereOfMode, type ShowsEntry } from './agencyShows.js';

/** What the browser needs to decide whether an agency belongs in its catalog: the agency's slug, and its own `shows` when it carries one. */
export type BrowserAgencyVisibility = ShowsEntry;

export interface AgencyVisibilityContext {
  mode: AtlasMode;
}

/** Whether an agency belongs in the browser's current agency catalog: its `map` setting, read for this build (CIV-4187). */
export function isAgencyVisibleInBrowser(
  agency: BrowserAgencyVisibility,
  context: AgencyVisibilityContext,
): boolean {
  return agencyShowsOf(agency, 'map', showsWhereOfMode(context.mode));
}

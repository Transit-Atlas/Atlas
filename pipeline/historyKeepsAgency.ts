import { agencyShows } from '../shared/agencyShows.js';

/**
 * CIV-6404 (#1682): History publishes an agency only while Atlas has it (it is in the agency index built from
 * config/agencies) and its setting shows it in History. An agency with no config counts as "public" to agencyShows, so
 * southportlandme, removed as a duplicate of portlandme (CIV-3238), stayed in History from its published sidecar.
 */
export function historyKeepsAgency(slug: string, inIndex: (slug: string) => boolean): boolean {
  return inIndex(slug) && agencyShows(slug, 'history', 'public');
}

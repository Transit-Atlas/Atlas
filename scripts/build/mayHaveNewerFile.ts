/**
 * CIV-7925: whether the agency may have a newer schedule file than the one its page shows, so the page doesn't say the
 * agency hasn't published one. Read from the config at every site build, not saved with the page figures: a hold that starts or
 * clears between two map updates shows at the next deploy.
 */
import { readFileSync } from 'node:fs';
import type { AgencyPageSummary } from '../../shared/agencyPages';
import { mayHaveNewerFile, type NewerFile } from '../../shared/mayHaveNewerFile';

export function withMayHaveNewerFile(agencies: AgencyPageSummary[], configDir = 'config/agencies'): AgencyPageSummary[] {
  return agencies.map(a => mayHaveNewerFile(JSON.parse(readFileSync(`${configDir}/${a.slug}.json`, 'utf8')) as NewerFile) ? { ...a, mayHaveNewerFile: true } : a);
}

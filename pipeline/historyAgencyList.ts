/**
 * Write shared/data/history-agencies.json: the agencies that pass the History bar
 * (10+ distinct years), so the UI can mark them without loading the multi-MB
 * history-config.json. build-history.ts refreshes this file on every real run, and the site's build rewrites it from the
 * published history-config.json (scripts/build/build-history-agency-list.ts, CIV-5884).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildHistoryAgencyList, type HistoryEligibilityOptions } from '../shared/historyEligibility.js';

export const HISTORY_AGENCY_LIST_PATH = resolve(import.meta.dirname, '../shared/data/history-agencies.json');

export function writeHistoryAgencyList(rows: Parameters<typeof buildHistoryAgencyList>[0], options: HistoryEligibilityOptions = {}): number {
  const list = buildHistoryAgencyList(rows, options);
  writeFileSync(HISTORY_AGENCY_LIST_PATH, `${JSON.stringify(list, null, 2)}\n`);
  return list.slugs.length;
}

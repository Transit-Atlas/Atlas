#!/usr/bin/env npx tsx
/**
 * Write shared/data/history-agencies.json: the agencies that pass the History bar
 * (10+ distinct years), so the UI can mark them without loading the multi-MB
 * history-config.json.
 *
 * CIV-5884: the site's build runs this first (`--build`), so every deploy (each push to main and the daily deploy) bundles
 * the list from the published history-config.json, the one source; nobody rebuilds or commits it by hand. The committed copy
 * is only a seed for tests and offline work, and `--build` keeps it when R2 can't be read, so a build never fails on it.
 *   npm run build:history-agencies            # reads R2's atlas/history-config.json
 *   npm run build:history-agencies -- <file>  # reads a local history-config JSON
 */
import '../ops/count-reads.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_R2_PUBLIC_URL } from '../../shared/config.js';
import { historyV2Enabled } from '../../shared/rules/flags.js';
import { buildHistoryAgencyList, type HistoryEligibilityOptions } from '../../shared/historyEligibility.js';

export const HISTORY_AGENCY_LIST_PATH = resolve(import.meta.dirname, '../../shared/data/history-agencies.json');

export function writeHistoryAgencyList(rows: Parameters<typeof buildHistoryAgencyList>[0], options: HistoryEligibilityOptions = {}): number {
  const list = buildHistoryAgencyList(rows, options);
  writeFileSync(HISTORY_AGENCY_LIST_PATH, `${JSON.stringify(list, null, 2)}\n`);
  return list.slugs.length;
}

/**
 * The rule the published file was built with: v2 (real years only) when it holds v2 snapshots, as every History build since
 * #1703 does (a v1 build refuses to overwrite them); a v2 snapshot carries `v2`, an object with its refDate. Read from the
 * data, not this process's env (the site's build has none).
 */
export function publishedHistoryOptions(rows: ReadonlyArray<{ routes?: ReadonlyArray<{ snapshots?: ReadonlyArray<{ v2?: unknown }> }> }>): HistoryEligibilityOptions {
  const v2 = historyV2Enabled(process.env.ATLAS_HISTORY_V2) || rows.some(a => a.routes?.some(r => r.snapshots?.some(s => !!s.v2)));
  return { realYearsOnly: v2 };
}

async function main() {
  const args = process.argv.slice(2);
  const build = args.includes('--build');
  const file = args.find(a => !a.startsWith('--'));
  let rows: Parameters<typeof buildHistoryAgencyList>[0];
  try {
    rows = file
      ? JSON.parse(readFileSync(resolve(file), 'utf8'))
      : await fetch(`${process.env.R2_PUBLIC_URL ?? DEFAULT_R2_PUBLIC_URL}/atlas/history-config.json`).then(r => {
        if (!r.ok) throw new Error(`history-config.json: HTTP ${r.status}`);
        return r.json();
      });
  } catch (err) {
    if (!build) throw err;
    console.warn(`History agencies: kept the committed list (${(err as Error).message})`);
    return;
  }
  const count = writeHistoryAgencyList(rows, publishedHistoryOptions(rows as Parameters<typeof publishedHistoryOptions>[0]));
  console.log(`Wrote ${HISTORY_AGENCY_LIST_PATH} (${count} agencies)`);
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch(err => { console.error(err); process.exit(1); });
}

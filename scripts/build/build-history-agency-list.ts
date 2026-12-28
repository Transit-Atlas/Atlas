#!/usr/bin/env npx tsx
/**
 * Write shared/data/history-agencies.json: the agencies that pass the History bar
 * (10+ distinct years), so the UI can mark them without loading the multi-MB
 * history-config.json.
 *
 * CIV-5884: the site's build runs this first (`--build`), so every deploy (each push to main and the daily deploy) bundles
 * the list from the published history-config.json, the one source; nobody rebuilds or commits it by hand. The committed copy
 * is only a seed for tests and offline work, and `--build` keeps it when R2 can't be read, so a build never fails on it.
 * CIV-7839: the public address refuses GitHub's machines, and site builds get no storage keys. So the daily deploy makes the list in a
 * job of its own with keys that can only read, and hands it to the builds as a file (ATLAS_HISTORY_LIST), which comes first here.
 *   npm run build:history-agencies            # reads R2's atlas/history-config.json
 *   npm run build:history-agencies -- <file>  # reads a local history-config JSON
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

/** The published history-config.json: from storage where its keys are set (never in a site build), else from the public address. */
async function publishedHistory(build: boolean): Promise<string> {
  if (!build && process.env.R2_ACCESS_KEY_ID) {
    const { r2Get } = await import('../../pipeline/r2.js'); // here, because Vercel's build has no pipeline folder
    const text = await r2Get('atlas/history-config.json');
    if (text === null) throw new Error("history-config.json isn't in storage");
    return text;
  }
  const res = await fetch(`${process.env.R2_PUBLIC_URL ?? DEFAULT_R2_PUBLIC_URL}/atlas/history-config.json`);
  if (!res.ok) throw new Error(`history-config.json: HTTP ${res.status}`);
  return res.text();
}

/** The list the daily deploy handed over, or null when there is none or it isn't one. */
export function handedOverList(path = process.env.ATLAS_HISTORY_LIST): string | null {
  if (!path || !existsSync(path)) return null;
  try {
    const text = readFileSync(path, 'utf8');
    const { slugs } = JSON.parse(text) as { slugs?: unknown };
    return Array.isArray(slugs) && slugs.length > 0 && slugs.every(s => typeof s === 'string') ? text : null;
  } catch {
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const build = args.includes('--build');
  const file = args.find(a => !a.startsWith('--'));
  const handed = build ? handedOverList() : null;
  if (handed) {
    writeFileSync(HISTORY_AGENCY_LIST_PATH, handed);
    console.log('History agencies: the list the daily deploy fetched');
    return;
  }
  if (build && process.env.ATLAS_HISTORY_LIST) console.log("::warning::The daily deploy's list of agencies with History isn't here, so this build looks for its own");
  let rows: Parameters<typeof buildHistoryAgencyList>[0];
  try {
    rows = JSON.parse(file ? readFileSync(resolve(file), 'utf8') : await publishedHistory(build));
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

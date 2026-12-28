#!/usr/bin/env npx tsx
/**
 * CIV-4851 (#1515): re-read one agency's older History v1 route saves by the map's own reader. READ-ONLY by default.
 *
 *   ATLAS_HISTORY_V2=1 npx tsx pipeline/history-v1-grade-reread.ts --slug brampton --out tmp/reread [--period <periodKey>]
 *   ATLAS_HISTORY_V2=1 npx tsx pipeline/history-v1-grade-reread.ts --slug brampton --out tmp/reread --write --ticket CIV-4851
 *
 * Writes <out>/{slug}-report.json (per file old vs new per period, per-slug totals, the planned backup list) and
 * <out>/{slug}-summary.md. --write (ticket CIV-4851 only) first copies every changed file to
 * history-v1-replaced/CIV-4851/<original key>, then overwrites; see historyV1Reread.ts. The workflow runs it only at main's tip.
 */
import '../scripts/ops/count-reads.mjs';
import { applyPublishFlags, assertPublishFlagsSet } from './publishFlags.js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isEntryPoint, parseFlags } from './historyPublishLib.js';
import { historyV2FromEnv } from './historyV2Flag.js';
import { applyReread, planReread, summaryMarkdown, type PlanDeps } from './historyV1Reread.js';
import { historyFeedConfig } from './historyFeedConfig.js';

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

async function main(): Promise<number> {
  await import('./loadEnv.js');
  // CIV-6037: here, not only per period, where a failure is recorded as a skip.
  applyPublishFlags();
  assertPublishFlagsSet();
  const { values, bools } = parseFlags(process.argv.slice(2), ['--slug', '--out', '--period', '--ticket'], ['--write']);
  const slug = values['--slug'];
  const out = values['--out'];
  if (!slug || !out || !SLUG_RE.test(slug)) throw new Error('Usage: history-v1-grade-reread.ts --slug <slug> --out <dir> [--period <periodKey>] [--write --ticket CIV-4851]');
  if (!historyV2FromEnv()) throw new Error('ATLAS_HISTORY_V2=1 is required (the route keys must match the v2 sidecars)');
  const write = bools.has('--write');
  if (write && values['--ticket'] !== 'CIV-4851') throw new Error('--write needs --ticket CIV-4851');
  if (!write && values['--ticket']) throw new Error('--ticket is only for --write');

  const index = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<Record<string, any>> };
  const listed = index.agencies.find(a => a.slug === slug);
  if (!listed) throw new Error(`unknown slug ${slug}`);
  // CIV-5858: this re-reads past periods, so a map-only exclusion (historyKeepsExcludedRoutes) must not apply to them.
  const agency = historyFeedConfig(listed);
  const splitKeys = (JSON.parse(readFileSync(resolve('config/history-route-splits.json'), 'utf8')) as Record<string, string[]>)[slug] ?? [];
  // The v1 builders key a period by feed_end_date, else the feed version (refresh/historySnapshot.ts).
  const currentPeriodKey: string | null = agency.lastFeedExpiry ?? agency.lastFeedVersion ?? null;

  const r2 = await import('./r2.js');
  const { processAgencyFeeds } = await import('./agencyFeeds.js');
  const { splitLumpedRoutes } = await import('./historyRouteSplits.js');
  const { peekFeedDates } = await import('./feedDates.js');
  const { feedSetSha256 } = await import('./feedPeek.js');

  const deps: PlanDeps = {
    list: p => r2.r2ListArchive(p),
    get: k => r2.r2GetArchive(k),
    getBuffer: k => r2.r2GetArchiveBuffer(k),
    liveFeatures: async s => {
      const raw = await r2.r2Get(`atlas/${s}.json`);
      return raw ? (JSON.parse(raw) as { features?: Array<{ properties: Record<string, unknown> }> }).features ?? [] : null;
    },
    rebuild: async (buf, pin) => {
      const split = await splitLumpedRoutes(buf, splitKeys);
      const processed = await processAgencyFeeds(split.buf, [], { ...agency, supplementalFeedUrls: [] } as any, pin.overrides, () => {});
      return { features: (JSON.parse(processed.geojson) as { features: Array<{ properties: Record<string, unknown> }> }).features, referenceDate: processed.referenceDate };
    },
    feedHash: b => feedSetSha256([b]),
    feedDates: b => peekFeedDates(b),
  };

  const plan = await planReread(deps, slug, { currentPeriodKey, period: values['--period'] });
  mkdirSync(resolve(out), { recursive: true });
  const { changes: _changes, ...report } = plan;
  writeFileSync(resolve(out, `${slug}-report.json`), JSON.stringify(report, null, 2));
  writeFileSync(resolve(out, `${slug}-summary.md`), summaryMarkdown(plan));
  console.log(`${slug}: ${JSON.stringify(plan.totals)}`);

  if (!write) return 0;
  const result = await applyReread({ get: k => r2.r2GetArchive(k), put: (k, b) => r2.r2PutArchiveJson(k, b) }, plan.changes, values['--ticket'], process.env, l => console.log(`${slug}: ${l}`));
  console.log(`${slug}: ${JSON.stringify(result)}`);
  return 0;
}

if (isEntryPoint(import.meta.url)) main().then(code => { process.exitCode = code; }).catch(err => { console.error(err instanceof Error ? err.message : err); process.exit(1); });

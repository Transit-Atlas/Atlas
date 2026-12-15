#!/usr/bin/env npx tsx
/**
 * CIV-6037: does this job read routes the way the published map does? Builds the agency's CURRENT feed (the zip the live release
 * was built from) with this job's own settings, and compares each route's weekday figures, as History would save them, with the
 * same figures taken from the live release's file. History's re-read ran four times with a switch missing because its dry run was
 * only ever compared with itself. Read-only.
 *
 *   npx tsx pipeline/history-map-check.ts --slug stm --out tmp/map-check.json [--allow 0]
 *
 * --allow <n>: how many routes may differ, after the dry run's list was read (a rule on main that the live release doesn't have
 * yet). Exit 1 when more differ, or when nothing could be compared. The upload of a re-read refuses without a passing report.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { HistoryV2SidecarRoute } from '../shared/historyV2.js';
import { flagValue } from './cliFlags.js';
import { isEntryPoint } from './historyPublishLib.js';

export interface MapCheck { slug: string; ok: boolean; reason?: string; releaseId?: string; compared: number; same: number; differ: Array<{ route: string; map: string; history: string }> }

/** The weekday reading with its keys in one order, so only values are compared. */
function reading(r: HistoryV2SidecarRoute): string {
  const sorted = (v: unknown): unknown => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v;
  return JSON.stringify(sorted(r.rep));
}

/** Compares the routes both sides have. A route only one side has isn't a reading difference (a supplemental feed's, say). */
export function compareWithMap(slug: string, map: Record<string, HistoryV2SidecarRoute>, history: Record<string, HistoryV2SidecarRoute>, allow = 0): MapCheck {
  const shared = Object.keys(map).filter(k => history[k]).sort();
  const differ = shared.filter(k => reading(map[k]) !== reading(history[k])).map(k => ({ route: k, map: reading(map[k]), history: reading(history[k]) }));
  const ok = shared.length > 0 && differ.length <= allow;
  return { slug, ok, ...(shared.length === 0 ? { reason: 'no route to compare' } : ok ? {} : { reason: `${differ.length} route(s) read differently from the live map` }), compared: shared.length, same: shared.length - differ.length, differ };
}

/** What the upload asks of the report before it writes a re-read. Returns the refusal, or null. */
export function mapCheckRefusal(slug: string, path: string | undefined): string | null {
  if (!path) return 'a re-read needs --map-check <report> (pipeline/history-map-check.ts): nothing shows this job reads routes as the live map does';
  let report: Partial<MapCheck>;
  try { report = JSON.parse(readFileSync(path, 'utf8')) as Partial<MapCheck>; } catch { return `could not read the map check ${path}`; }
  if (report.slug !== slug) return `the map check is for ${report.slug}, not ${slug}`;
  return report.ok === true && (report.compared ?? 0) > 0 ? null : `the map check failed: ${report.reason ?? 'no result'}`;
}

type Features = Array<{ properties: Record<string, unknown> }>;

async function check(slug: string, allow: number): Promise<MapCheck> {
  const none = (reason: string): MapCheck => ({ slug, ok: false, reason, compared: 0, same: 0, differ: [] });
  const index = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<Record<string, any>> };
  const agency = index.agencies.find(a => a.slug === slug);
  if (!agency) return none('not in the agency index');
  const { r2Get, r2GetArchiveBuffer } = await import('./r2.js');
  const release = JSON.parse(await r2Get('atlas/release.json') ?? 'null') as { releaseId: string; generatedAt: string; agencyPrefix: string } | null;
  if (!release) return none('atlas/release.json is missing');
  const raw = await r2Get(`${release.agencyPrefix}/${slug}.json`);
  if (!raw) return none(`no file in ${release.releaseId}`);
  const live = JSON.parse(raw) as { features: Features; builtFrom?: { feed?: string } };
  const zip = agency.lastRawArchiveKey ? await r2GetArchiveBuffer(`gtfs/archive/${slug}/${agency.lastRawArchiveKey}.zip`) : null;
  if (!zip) return none('the current feed is not in the archive');
  const { zipContentKey } = await import('./feedPeek.js');
  if (live.builtFrom?.feed && live.builtFrom.feed !== zipContentKey(zip)) return none('the archived current feed is not the one the live release was built from');
  // The release's own day, so both sides read the same service week.
  process.env.ATLAS_RUN_AT = release.generatedAt;
  const { processAgencyFeeds } = await import('./agencyFeeds.js');
  const { buildV2Routes } = await import('./historyV2.js');
  const built = await processAgencyFeeds(zip, [], { ...agency, supplementalFeedUrls: [] } as any, {}, () => {});
  const ours = (JSON.parse(built.geojson) as { features: Features }).features;
  return { ...compareWithMap(slug, buildV2Routes(live.features).routes, buildV2Routes(ours).routes, allow), releaseId: release.releaseId };
}

if (isEntryPoint(import.meta.url)) {
  (async () => {
    await import('./loadEnv.js');
    const slug = flagValue('--slug');
    const out = flagValue('--out');
    const allow = Number(flagValue('--allow') || 0);
    if (!slug || !out || !Number.isInteger(allow) || allow < 0) throw new Error('Usage: history-map-check.ts --slug <slug> --out <report.json> [--allow <routes>]');
    const r = await check(slug, allow);
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), JSON.stringify(r, null, 2));
    console.log(`MAP CHECK ${r.ok ? 'PASS' : 'FAIL'}: ${slug}: ${r.same} of ${r.compared} routes read as the live map (${r.releaseId ?? 'no release'})${r.reason ? `; ${r.reason}` : ''}`);
    for (const d of r.differ.slice(0, 10)) console.log(`  ${d.route}: map ${d.map}  this job ${d.history}`);
    if (!r.ok) process.exitCode = 1;
  })().catch(err => { console.error(err); process.exit(1); });
}

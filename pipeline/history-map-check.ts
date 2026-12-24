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
import { flagValue } from './cliFlags.js';
import { compareWithMap, type MapCheck } from './historyMapCheck.js';
import { isEntryPoint } from './historyPublishLib.js';
import { agencyFileKey, type AgencyFilePointer } from '../shared/agencyReuse.js';

type Features = Array<{ properties: Record<string, unknown> }>;

async function check(slug: string, allow: number): Promise<MapCheck> {
  const none = (reason: string): MapCheck => ({ slug, ok: false, reason, compared: 0, same: 0, differ: [] });
  const index = JSON.parse(readFileSync(resolve('public/data/index.json'), 'utf8')) as { agencies: Array<Record<string, any>> };
  const agency = index.agencies.find(a => a.slug === slug);
  if (!agency) return none('not in the agency index');
  const { r2Get, r2GetArchiveBuffer } = await import('./r2.js');
  const release = JSON.parse(await r2Get('atlas/release.json') ?? 'null') as (AgencyFilePointer & { generatedAt: string }) | null;
  if (!release) return none('atlas/release.json is missing');
  const raw = await r2Get(agencyFileKey(release, slug));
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

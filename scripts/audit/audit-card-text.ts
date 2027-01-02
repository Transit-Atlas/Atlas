/**
 * CIV-3786: sweep route cards for basic broken text ("to Route", blank figures, raw IDs, duplicated rows), with counts by
 * kind and agency. Read-only: reads release agency files, never writes to R2.
 *
 *   npx tsx scripts/audit/audit-card-text.ts [--out findings.json] [--dir <folder of <slug>.json>] [--slugs a,b]
 *
 * With no --dir it reads the live release (atlas/release.json) for every agency in public/data/index.json: through the R2
 * API when R2 keys are set (CI: GitHub runners get HTTP 403 from the public URL, CIV-3971), otherwise the public URL.
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { R2_PUBLIC_URL } from '../../shared/config.js';
import { releaseAgenciesPrefix } from '../../shared/rules/paths.js';
import { r2Get } from '../../pipeline/r2.js';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import { forgetSavedMarks } from '../../shared/steadyCardRows';
import type { ShapeProperties } from '../../shared/cardTypes';
import { cardTextFindings, type CardTextFinding } from './cardTextCheck';
import { agencyShowsPublicly, type ShowsEntry } from '../../shared/agencyShows.js';
import { arg } from '../lib/cliArg';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse.js';

/**
 * CIV-4605: the agencies the live release has files for, the publicly shown ones. A hidden or Mac-only agency has none,
 * so reading it listed 183 agencies as "no agency file" (Atlas-Internal #1384); a public one with no file is still listed.
 */
export const releaseSlugs = (entries: readonly (ShowsEntry & { slug: string })[]): string[] =>
  entries.filter(a => agencyShowsPublicly(a)).map(a => a.slug);

const out = arg('--out');
const dir = arg('--dir');
const only = new Set((arg('--slugs') ?? '').split(',').filter(Boolean));

type Json = { features?: GeoJSON.Feature[]; releaseId?: string; agencyReuse?: Record<string, string> } | null;

/** CIV-3971: read a bucket key through the R2 API (read-only GET) when keys are set, else the public URL. */
async function getKey(key: string): Promise<Json> {
  if (process.env.R2_ACCESS_KEY_ID && process.env.R2_BUCKET_NAME) {
    const text = await r2Get(key);
    return text ? JSON.parse(text) : null;
  }
  const res = await fetch(`${R2_PUBLIC_URL}/${key}?v=${Date.now().toString(36)}`, { signal: AbortSignal.timeout(60000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} reading ${key}`);
  return await res.json();
}

/** Each agency's slug and a loader for its release file. */
async function sources(): Promise<Array<{ slug: string; load: () => Promise<{ features?: GeoJSON.Feature[] } | null> }>> {
  if (dir) {
    return readdirSync(dir).filter(f => f.endsWith('.json')).map(f => basename(f, '.json'))
      .filter(slug => only.size === 0 || only.has(slug))
      .map(slug => ({ slug, load: async () => JSON.parse(readFileSync(resolve(dir, `${slug}.json`), 'utf8')) }));
  }
  const pointer = await getKey('atlas/release.json');
  if (!pointer?.releaseId) throw new Error('No release id in atlas/release.json');
  const indexPath = resolve('public/data/index.json');
  if (!existsSync(indexPath)) throw new Error('public/data/index.json is missing (run npm run build:agency-index)');
  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  const slugs = releaseSlugs(Array.isArray(index) ? index : index.agencies);
  const holder: AgencyFilePointer = { releaseId: pointer.releaseId, agencyPrefix: releaseAgenciesPrefix(pointer.releaseId), agencyReuse: pointer.agencyReuse };
  return slugs.filter(slug => only.size === 0 || only.has(slug))
    .map(slug => ({ slug, load: () => getKey(agencyFileKey(holder, slug)) }));
}

export async function runCardTextAudit(): Promise<{ findings: CardTextFinding[]; agencies: number; failed: Array<{ slug: string; reason: string }> }> {
  const findings: CardTextFinding[] = [];
  const failed: Array<{ slug: string; reason: string }> = [];
  let agencies = 0;
  for (const { slug, load } of await sources()) {
    let j: Json;
    try { j = await load(); } catch (error) { failed.push({ slug, reason: error instanceof Error ? error.message : String(error) }); continue; }
    if (!j?.features) { failed.push({ slug, reason: 'no agency file' }); continue; }
    agencies++;
    try {
      forgetSavedMarks(j.features as never); // CIV-7730: this audits today's card code, not the marks the release saved
      normalizeRouteFilterFeatures(j.features as never);
      findings.push(...cardTextFindings(slug, j.features.map(f => f.properties as ShapeProperties), j.features));
    } catch (error) {
      failed.push({ slug, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  // CIV-3971: a sweep that read almost nothing is a broken check, not a clean report.
  if (failed.length > 0 && agencies < failed.length) {
    throw new Error(`Read ${agencies} agency files and failed ${failed.length} (first: ${failed[0].slug}, ${failed[0].reason})`);
  }
  return { findings, agencies, failed };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('audit-card-text.ts')) {
  const { findings, agencies, failed } = await runCardTextAudit();
  const byKind = new Map<string, Map<string, number>>();
  for (const f of findings) {
    const m = byKind.get(f.kind) ?? byKind.set(f.kind, new Map()).get(f.kind)!;
    m.set(f.agency, (m.get(f.agency) ?? 0) + 1);
  }
  console.log(`${agencies} agencies read, ${findings.length} findings${failed.length ? `, ${failed.length} agencies not read` : ''}`);
  for (const [kind, m] of byKind) {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    console.log(`${kind}: ${total} in ${m.size} agencies (${[...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a, n]) => `${a} ${n}`).join(', ')})`);
  }
  if (out) writeFileSync(out, JSON.stringify({ findings, failed }, null, 1));
}

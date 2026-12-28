/**
 * CIV-5667: the published release's route files for the agency-page build (build-agency-page-summaries.ts): fetched with
 * retries, cached per release under tmp/agency-pages-cache so an interrupted full run resumes. Read-only against R2.
 */
import '../../shared/count-reads.mjs';
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { R2_PUBLIC_URL } from '../../shared/config';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';

export type Feature = { geometry: { type: string }; properties: Record<string, unknown> };

// CIV-315: release route files, cached per release so an interrupted full run can resume.
const CACHE_ROOT = 'tmp/agency-pages-cache';
export const useCache = !process.argv.includes('--no-cache');

/** Delete every cached release but this one (each holds about 1.5 GB). */
export function pruneReleaseCache(releaseId: string, cacheRoot: string | null = useCache ? CACHE_ROOT : null): void {
  if (!cacheRoot || !existsSync(cacheRoot)) return;
  for (const dir of readdirSync(cacheRoot)) if (dir !== releaseId) rmSync(join(cacheRoot, dir), { recursive: true, force: true });
}

/** CIV-6177: resumingRoutes is each route between seasons and the first day it runs again (yyyymmdd, pipeline/seasonalPause.ts). */
type RouteFile = { features: Feature[]; resumingRoutes?: Record<string, string> };
const isRouteFile = (data: unknown): data is RouteFile => Array.isArray((data as RouteFile | null)?.features);

/**
 * One agency's route file from the release: the cached copy when there is one, else fetched and
 * cached. Only a complete file (it parses and has a features array) is cached; a leftover .part file
 * from a stopped run is never read.
 */
export async function getReleaseAgency(
  release: AgencyFilePointer,
  slug: string,
  cacheRoot: string | null = useCache ? CACHE_ROOT : null,
): Promise<RouteFile> {
  const url = `${R2_PUBLIC_URL}/${agencyFileKey(release, slug)}`;
  if (!cacheRoot) return (await fetchJson(url, isRouteFile)).data;
  const dir = join(cacheRoot, release.releaseId);
  const file = join(dir, `${slug}.json`);
  if (existsSync(file)) {
    try {
      const cached: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (isRouteFile(cached)) return cached;
    } catch {
      // unreadable: fetched again below
    }
    rmSync(file, { force: true });
  }
  const { text, data } = await fetchJson(url, isRouteFile);
  mkdirSync(dir, { recursive: true });
  // Write then rename, so a run stopped mid-write never leaves a truncated file behind.
  writeFileSync(`${file}.part`, text);
  renameSync(`${file}.part`, file);
  return data;
}

/** Fetch and parse, retrying a failed request, a bad status, unparseable JSON or a failed shape check alike. */
async function fetchJson<T>(url: string, check: (data: unknown) => data is T): Promise<{ text: string; data: T }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const text = await res.text();
      const data: unknown = JSON.parse(text);
      if (!check(data)) throw new Error(`Unexpected JSON shape for ${url}`);
      return { text, data };
    } catch (err) {
      lastError = err;
      if (attempt < 4) await new Promise(r => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastError;
}

export async function fetchReleaseJson<T>(url: string): Promise<T> {
  return (await fetchJson(url, (data: unknown): data is T => data != null)).data;
}

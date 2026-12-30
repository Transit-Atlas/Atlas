/**
 * fare-overrides.json: per-agency adult fares that take precedence over the legacy `fare`
 * field in index.json.
 *
 * #1367: this used to be a public-URL fetch (data.transitatlas.fyi) that fell back to the legacy
 * fare on any failure. A Cloudflare challenge or dropped connection on a runner then published
 * old fares without a word. With R2 keys it is now read through R2 like every other pipeline
 * artifact, and any failure other than "the file does not exist" throws, so the run exits non-zero.
 */
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { r2Get } from './r2.js';
import { R2_PUBLIC_URL } from '../shared/config.js';

export const FARE_OVERRIDES_KEY = 'atlas/fare-overrides.json';

/** CIV-7913: a keyless build runs once per agency and each run was billed for this file again, so this Mac keeps the public one this long. */
export const FARE_COPY_MS = 10 * 60_000;
const FARE_COPY = join(homedir(), 'Library/Caches/atlas-fare-overrides.json');

export type FareOverrides = Record<string, { adult?: number }>;

export interface FareOverridesDeps {
  /** True when the run has R2 keys (refresh always does; process-gtfs unless a keyless --dry-run). */
  hasR2Keys?: boolean;
  r2Get?: (key: string) => Promise<string | null>;
  fetch?: typeof fetch;
  publicUrl?: string;
  /** Where the public file is kept between keyless runs; null keeps nothing (a cloud job, or anything but a Mac). */
  copy?: string | null;
  now?: () => number;
  log?: (message: string) => void;
}

/**
 * The fare that fills routes whose feed has no fare (computeRouteBaseFares never overrides a
 * feed fare): the override's adult fare, else the legacy index.json fare. Refresh, process-gtfs and
 * the rebuild path (reprocess-derived-artifacts, #1535) all resolve it here so they agree.
 */
export function manualBaseFareFor(overrides: FareOverrides, slug: string, legacyFare?: number | null): number | undefined {
  return overrides[slug]?.adult ?? legacyFare ?? undefined;
}

export function parseFareOverrides(raw: string, source: string): FareOverrides {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`fare-overrides.json from ${source} is not valid JSON (${(err as Error).message}); refusing to fall back to legacy fares.`);
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`fare-overrides.json from ${source} is not an object; refusing to fall back to legacy fares.`);
  }
  return parsed as FareOverrides;
}

/** Where the copy is kept: on a Mac only, never in a cloud job or a test. */
export function fareCopyPlace(platform: string = process.platform, env: Record<string, string | undefined> = process.env): string | null {
  return platform === 'darwin' && !env.CI && !env.VITEST ? FARE_COPY : null;
}

/** The kept file, if it is this address's, recent and whole; otherwise null, and the public file is read. */
function readFareCopy(file: string, url: string, now: number): { overrides: FareOverrides; age: number } | null {
  try {
    const age = now - statSync(file).mtimeMs;
    // A file's time has fractions of a millisecond and the clock doesn't, so one just written can look a moment ahead. Further ahead is a clock set back.
    if (age < -1000 || age >= FARE_COPY_MS) return null;
    const { from, text } = JSON.parse(readFileSync(file, 'utf8')) as { from?: string; text?: string };
    return from === url && text ? { overrides: parseFareOverrides(text, file), age } : null;
  } catch { return null; }
}

/** Only a file that was read whole and parsed gets here, so a refusal is never kept. Under another name first: runs go side by side. */
function keepFareCopy(file: string, url: string, text: string): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const part = `${file}.${process.pid}.part`;
    writeFileSync(part, JSON.stringify({ from: url, text }));
    renameSync(part, file);
  } catch { /* the next run reads the public file */ }
}

export async function loadFareOverrides(deps: FareOverridesDeps = {}): Promise<FareOverrides> {
  const hasR2Keys = deps.hasR2Keys ?? Boolean(process.env.R2_ACCESS_KEY_ID);
  const log = deps.log ?? ((message: string) => console.log(message));

  if (hasR2Keys) {
    // r2Get returns null only for NoSuchKey; anything else (auth, network after retries) throws.
    const raw = await (deps.r2Get ?? r2Get)(FARE_OVERRIDES_KEY);
    if (raw == null) {
      log(`  fare overrides: ${FARE_OVERRIDES_KEY} not found in R2; using legacy fares`);
      return {};
    }
    const overrides = parseFareOverrides(raw, 'R2');
    log(`  fare overrides: ${Object.keys(overrides).length} agencies from R2`);
    return overrides;
  }

  // Keyless local dry run only (process-gtfs --dry-run in a worktree): the public file, but a
  // refusal or network error still fails the run instead of silently using legacy fares.
  const url = `${(deps.publicUrl ?? R2_PUBLIC_URL).replace(/\/$/, '')}/${FARE_OVERRIDES_KEY}`;
  const copy = deps.copy !== undefined ? deps.copy : fareCopyPlace();
  const now = deps.now ?? Date.now;
  const kept = copy ? readFareCopy(copy, url, now()) : null;
  if (kept) {
    log(`  fare overrides: ${Object.keys(kept.overrides).length} agencies from this Mac's copy of ${url}, ${Math.max(0, Math.round(kept.age / 60_000))} min old (no R2 keys)`);
    return kept.overrides;
  }
  const res = await (deps.fetch ?? fetch)(url);
  if (res.status === 404) {
    log(`  fare overrides: ${url} not found; using legacy fares`);
    return {};
  }
  if (!res.ok) {
    const by = [res.headers.get('server'), res.headers.get('cf-mitigated') && `cf-mitigated=${res.headers.get('cf-mitigated')}`]
      .filter(Boolean).join(' ');
    throw new Error(`Could not read ${url}: HTTP ${res.status}${by ? ` (${by})` : ''}; refusing to fall back to legacy fares.`);
  }
  const text = await res.text();
  const overrides = parseFareOverrides(text, url);
  if (copy) keepFareCopy(copy, url, text);
  log(`  fare overrides: ${Object.keys(overrides).length} agencies from ${url} (no R2 keys)`);
  return overrides;
}

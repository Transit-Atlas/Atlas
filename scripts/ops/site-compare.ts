#!/usr/bin/env npx tsx
/**
 * CIV-6008: compares the Cloudflare copy of the site with the live Vercel site, address by address: the status, where a
 * redirect goes, the content type and vercel.json's headers. The addresses are every fixed redirect and rewrite source in
 * vercel.json, each pattern with a sample, the functions, a hashed asset (--expect), a missing one, a missing page, and a shared map link as a
 * link-preview bot sees it. Read only: GET and HEAD requests, no redirects followed.
 *
 *   npx tsx scripts/ops/site-compare.ts [--live <origin>] [--test <origin>]   (defaults: SITE_URL and SITE_TEST_ORIGIN)
 *   npx tsx scripts/ops/site-compare.ts --expect <dist> [--test <origin>]
 *
 * Vercel's bot checkpoint answers every script with a 429 challenge, GitHub runners included, so the live side can't be
 * read by a script. --expect checks the deployed copy against what vercel.json says each address answers instead, with the
 * build folder for which files exist: the status, the redirect target, vercel.json's headers and the ones Vercel adds by itself
 * (vercelDefaults.ts), and that http goes to https. That catches a deploy or
 * setting mistake; it can't catch Vercel reading a rule differently, which a side-by-side browser look covers.
 *
 * Exits 1 when any address differs. Vercel's own headers (x-vercel-*, server, age) are not compared. The
 * X-Robots-Tag is judged by what each address should say (CIV-7304): none on the public address, noindex on every other.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ASK_VERSION_HEADER, HASHED_FILE, HASHED_FILE_CACHE, HSTS, NOINDEX_HEADER, NOINDEX_VALUE, REDIRECT_CACHE, VERSION_HEADER } from '../../workers/atlas-site-test/src/vercelDefaults.ts';
import { headersFor, redirectFor, rewriteFor, type VercelConfig } from '../../workers/atlas-site-test/src/vercelRules.ts';
import { SITE_TEST_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';

interface Rule { source: string; has?: { type: string; key?: string; value?: string }[] }
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Rule[]; rewrites: Rule[]; headers: Rule[] };

/** A sample value for each pattern part, so a pattern source becomes an address to ask. */
// The agency is the first one a vercel.json redirect points to, so no agency is named here (check:agency-exceptions).
const SAMPLE_AGENCY = (vercel.redirects as unknown as { destination: string }[]).map(r => /^\/agencies\/([a-z0-9-]+)$/.exec(r.destination)?.[1]).find(Boolean) ?? 'sample';
const SAMPLES: Record<string, string> = { slug: SAMPLE_AGENCY, agency: SAMPLE_AGENCY, route: '1', path: 'atlas/release.json' };
export const PREVIEW_BOT = 'Mozilla/5.0 (compatible; Twitterbot/1.0)';

export interface Probe { path: string; userAgent?: string }

/** A code file no build has (CIV-7179): its 404 must not be kept, though vercel.json gives real files at that address a year. */
export const MISSING_ASSET = '/assets/index-ZZZZ0000.js';

/** A real code file of the build, so the year-long cache is checked on one that exists. */
export function realAsset(files: readonly string[]): Probe[] {
  const file = files.find(f => /^[^/]+-[A-Za-z0-9_-]{8}\.js$/.test(f));
  return file ? [{ path: `/assets/${file}` }] : [];
}

/** The addresses to compare, from vercel.json and a fixed few. */
export function probes(): Probe[] {
  const paths = new Set<string>();
  for (const rule of [...vercel.redirects, ...vercel.rewrites]) {
    if (rule.has) continue;
    if (/\(/.test(rule.source)) continue;
    const path = rule.source.replace(/:([A-Za-z_]\w*)\*?/g, (_, name: string) => SAMPLES[name] ?? 'sample');
    paths.add(path);
  }
  for (const extra of ['/api/version', '/api/geo', '/api/privacy-region', '/api/share-image?lat=43.65&lng=-79.38&z=11', '/robots.txt', '/sitemap.xml', '/no/such/page', MISSING_ASSET, '/app.html']) paths.add(extra);
  return [...[...paths].map(path => ({ path })), { path: '/?lat=43.65&lng=-79.38&z=11', userAgent: PREVIEW_BOT }, { path: '/?lat=43.65&lng=-79.38&z=11' }];
}

/** The headers that must match: vercel.json's own and the ones a page's behaviour depends on. */
export const COMPARED_HEADERS = ['location', 'content-type', 'strict-transport-security', 'cache-control', ...new Set(vercel.headers.flatMap(h => (h as unknown as { headers: { key: string }[] }).headers.map(x => x.key.toLowerCase())))]
  .filter(h => h !== 'x-robots-tag');

/** Why an address's X-Robots-Tag is wrong for it (CIV-7304), or null: the public address must have none, any other copy noindex. */
export function noindexMiss(origin: string, got: string | null | undefined): string | null {
  const want = new URL(origin).host === new URL(SITE_URL).host ? null : NOINDEX_VALUE;
  return (got ?? null) === want ? null : `${NOINDEX_HEADER.toLowerCase()} on ${origin}: ${got ?? '(none)'}, expected ${want ?? '(none)'}`;
}

/** What every error answer says, so no browser keeps it (CIV-7179). */
const NOT_KEPT = 'no-store';

/** Asked over http as well (CIV-7223): it must go to the same address on https, with everything after the "?" kept. */
export const HTTP_PATH = '/about?atlas_internal=1&day=Sunday';

/** Why an http address doesn't go to its own https address, or null when it does. */
export function httpMiss(origin: string, got: { status: number; location: string | null }): string | null {
  const want = `${origin}${HTTP_PATH}`;
  return got.status === 308 && got.location === want ? null : `http doesn't go to https: ${got.status}${got.location ? ` to ${got.location}` : ', no redirect'}, expected 308 to ${want}`;
}

async function askHttp(origin: string): Promise<string | null> {
  const res = await fetch(`${origin.replace(/^https:/, 'http:')}${HTTP_PATH}`, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
  await res.arrayBuffer();
  return httpMiss(origin, { status: res.status, location: res.headers.get('location') });
}

export interface Answer { status: number; headers: Record<string, string>; noindex?: string | null; version?: string | null; json?: string }

/** CIV-7305: which uploaded version of the Worker must give every answer, and the headers that ask for it before it is public. */
export interface AskedVersion { id: string; headers: Record<string, string> }

/** One request every this many ms per host: Vercel's firewall challenges a fast burst from one address (HTTP 429). */
export const PACE_MS = 1500;

async function ask(origin: string, probe: Probe, extra: Record<string, string> = {}): Promise<Answer> {
  const res = await fetch(`${origin}${probe.path}`, { redirect: 'manual', headers: { ...extra, ...(probe.userAgent ? { 'User-Agent': probe.userAgent } : {}) }, signal: AbortSignal.timeout(30_000) });
  const body = await res.text();
  if (res.status === 429 && res.headers.get('x-vercel-mitigated')) {
    throw new Error(`${origin} answered with Vercel's bot challenge (429) at ${probe.path}: this address is being challenged, so the live answers can't be read from here. Try again later or from another runner.`);
  }
  const headers: Record<string, string> = {};
  for (const name of COMPARED_HEADERS) {
    const v = res.headers.get(name);
    if (v != null) headers[name] = name === 'location' ? v.replace(origin, '') : name === 'content-type' ? v.toLowerCase().replace(/\s+/g, '') : v;
  }
  return { status: res.status, headers, noindex: res.headers.get(NOINDEX_HEADER), version: res.headers.get(VERSION_HEADER), ...(/json/.test(headers['content-type'] ?? '') ? { json: body } : {}) };
}

/** The differences between the live answer and the test copy's, as short lines. */
export function differences(live: Answer, test: Answer): string[] {
  const out: string[] = [];
  if (live.status !== test.status) out.push(`status ${live.status} vs ${test.status}`);
  for (const name of COMPARED_HEADERS) {
    if (live.headers[name] !== test.headers[name]) out.push(`${name}: ${live.headers[name] ?? '(none)'} vs ${test.headers[name] ?? '(none)'}`);
  }
  return out;
}

/** What vercel.json says an address answers, given the built files: Vercel's order (redirect, file, function, rewrite). */
export function expected(probe: Probe, hasFile: (path: string) => boolean, origin = SITE_TEST_ORIGIN): Answer & { anyStatusBelow?: number } {
  const url = new URL(probe.path, origin);
  const request = new Request(url, { headers: probe.userAgent ? { 'User-Agent': probe.userAgent } : {} });
  const config = vercel as unknown as VercelConfig;
  const headers: Record<string, string> = { 'strict-transport-security': HSTS };
  for (const [k, v] of headersFor(config, request, url)) if (COMPARED_HEADERS.includes(k.toLowerCase())) headers[k.toLowerCase()] = v;
  const redirect = redirectFor(config, request, url);
  if (redirect) return { status: redirect.status, headers: { ...headers, location: redirect.location, 'cache-control': REDIRECT_CACHE } };
  const isFile = (p: string) => !p.endsWith('/') && p !== '/' && hasFile(p.split('?')[0]);
  if (isFile(url.pathname)) return { status: 200, headers: HASHED_FILE.test(url.pathname) ? { ...headers, 'cache-control': HASHED_FILE_CACHE } : headers };
  // A function, or a rewrite to one or to another address: its own answer, so only "not broken" is expected.
  if (url.pathname.startsWith('/api/')) return { status: 0, anyStatusBelow: 500, headers };
  const target = rewriteFor(config, request, url);
  if (target && (/^https?:/.test(target) || target.startsWith('/api/'))) return { status: 0, anyStatusBelow: 500, headers };
  if (target && isFile(target)) return { status: 200, headers };
  return { status: 404, headers: { ...headers, 'cache-control': NOT_KEPT } };
}

/** The differences between what vercel.json expects and what the copy answered (content type is the file's own). */
export function expectationMisses(want: Answer & { anyStatusBelow?: number }, got: Answer): string[] {
  const out: string[] = [];
  if (want.anyStatusBelow ? got.status >= want.anyStatusBelow : got.status !== want.status) out.push(`status ${got.status}, expected ${want.anyStatusBelow ? `under ${want.anyStatusBelow}` : want.status}`);
  if (got.status >= 400 && want.status !== 404 && got.headers['cache-control'] !== NOT_KEPT) out.push(`cache-control: ${got.headers['cache-control'] ?? '(none)'} on an error, expected ${NOT_KEPT}`);
  for (const name of COMPARED_HEADERS.filter(n => n !== 'content-type')) {
    if (name in want.headers && want.headers[name] !== got.headers[name]) out.push(`${name}: ${got.headers[name] ?? '(none)'}, expected ${want.headers[name]}`);
  }
  return out;
}

/** Tries at one address: a dropped connection, or for a while the old version while Cloudflare passes a change on. */
const TRIES = 6;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** One answer that must come from the version asked for. Throws when it never does: another version's answers say nothing about this one. */
export async function askVersion(origin: string, probe: Probe, version: AskedVersion | undefined, waitMs = 5000, tries = TRIES): Promise<Answer> {
  let last = '';
  for (let n = 0; n < tries; n++) {
    if (n) await pause(waitMs);
    try {
      const got = await ask(origin, probe, version && { ...version.headers, [ASK_VERSION_HEADER]: '1' });
      if (!version || got.version === version.id) return got;
      last = `version ${got.version ?? '(not said)'} answered, not ${version.id}`;
    } catch (error) { last = error instanceof Error ? error.message : String(error); }
  }
  throw new Error(`${probe.path} on ${origin}: ${last}`);
}

/** Every address on `test` against what vercel.json and the build folder say, as lines to print; `missed` counts the wrong ones. */
export async function checkAgainstBuild(test: string, dist: string, version?: AskedVersion, waitMs?: number): Promise<{ missed: number; lines: string[] }> {
  const hasFile = (p: string) => { const f = join(dist, decodeURIComponent(p)); return existsSync(f) && statSync(f).isFile(); };
  const asset = realAsset(readdirSync(join(dist, 'assets')));
  if (!asset.length) throw new Error(`No code file under ${join(dist, 'assets')}, so the year-long cache can't be checked.`);
  const list = [...probes(), ...asset];
  const lines: string[] = [];
  for (const probe of list) {
    const got = await askVersion(test, probe, version, waitMs);
    const misses = [...expectationMisses(expected(probe, hasFile, test), got), noindexMiss(test, got.noindex) ?? []].flat();
    if (misses.length) lines.push(`MISS ${probe.path}${probe.userAgent ? ' (preview bot)' : ''}: ${misses.join('; ')}`);
  }
  let missed = lines.length;
  lines.push(`${list.length - missed} of ${list.length} addresses on ${test} answer as vercel.json says.`);
  const http = await askHttp(test);
  if (http) missed++;
  lines.push(http ? `MISS ${http}` : `http goes to https on ${test}.`);
  return { missed, lines };
}

async function main(): Promise<void> {
  const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
  const live = arg('--live') ?? SITE_URL, test = arg('--test') ?? SITE_TEST_ORIGIN;
  const dist = arg('--expect');
  if (dist) {
    const { missed, lines } = await checkAgainstBuild(test, dist);
    console.log(lines.join('\n'));
    if (missed) process.exit(1);
    return;
  }
  const list = probes();
  let bad = 0;
  const http = await askHttp(test);
  if (http) { bad++; console.log(`DIFF ${http}`); }
  for (const probe of list) {
    const [a, b] = await Promise.all([ask(live, probe), ask(test, probe)]);
    await new Promise(resolve => setTimeout(resolve, PACE_MS));
    const diff = [...differences(a, b), noindexMiss(live, a.noindex) ?? [], noindexMiss(test, b.noindex) ?? []].flat();
    if (diff.length) { bad++; console.log(`DIFF ${probe.path}${probe.userAgent ? ' (preview bot)' : ''}: ${diff.join('; ')}`); }
  }
  console.log(`${list.length - bad + (http ? 1 : 0)} of ${list.length} addresses answer the same on ${test} as on ${live}.`);
  if (bad) process.exit(1);
}

if (process.argv[1]?.endsWith('site-compare.ts')) await main();

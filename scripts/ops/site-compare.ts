#!/usr/bin/env npx tsx
/**
 * CIV-6008: compares the Cloudflare copy of the site with the live Vercel site, address by address: the status, where a
 * redirect goes, the content type and vercel.json's headers. The addresses are every fixed redirect and rewrite source in
 * vercel.json, each pattern with a sample, the functions, a hashed asset, a missing page, and a shared map link as a
 * link-preview bot sees it. Read only: GET and HEAD requests, no redirects followed.
 *
 *   npx tsx scripts/ops/site-compare.ts [--live <origin>] [--test <origin>]   (defaults: SITE_URL and SITE_TEST_ORIGIN)
 *
 * Exits 1 when any address differs. What a test copy answers differently by design is not compared: the X-Robots-Tag
 * it adds everywhere, and Vercel's own headers (x-vercel-*, server, age).
 */
import { readFileSync } from 'node:fs';
import { SITE_TEST_ORIGIN, SITE_URL } from '../../shared/rules/paths.ts';

interface Rule { source: string; has?: { type: string; key?: string; value?: string }[] }
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { redirects: Rule[]; rewrites: Rule[]; headers: Rule[] };

/** A sample value for each pattern part, so a pattern source becomes an address to ask. */
// The agency is the first one a vercel.json redirect points to, so no agency is named here (check:agency-exceptions).
const SAMPLE_AGENCY = (vercel.redirects as unknown as { destination: string }[]).map(r => /^\/agencies\/([a-z0-9-]+)$/.exec(r.destination)?.[1]).find(Boolean) ?? 'sample';
const SAMPLES: Record<string, string> = { slug: SAMPLE_AGENCY, agency: SAMPLE_AGENCY, route: '1', path: 'atlas/release.json' };
export const PREVIEW_BOT = 'Mozilla/5.0 (compatible; Twitterbot/1.0)';

export interface Probe { path: string; userAgent?: string }

/** The addresses to compare, from vercel.json and a fixed few. */
export function probes(): Probe[] {
  const paths = new Set<string>();
  for (const rule of [...vercel.redirects, ...vercel.rewrites]) {
    if (rule.has) continue;
    if (/\(/.test(rule.source)) continue;
    const path = rule.source.replace(/:([A-Za-z_]\w*)\*?/g, (_, name: string) => SAMPLES[name] ?? 'sample');
    paths.add(path);
  }
  for (const extra of ['/api/version', '/api/geo', '/api/privacy-region', '/api/share-image?lat=43.65&lng=-79.38&z=11', '/robots.txt', '/sitemap.xml', '/no/such/page', '/app.html']) paths.add(extra);
  return [...[...paths].map(path => ({ path })), { path: '/?lat=43.65&lng=-79.38&z=11', userAgent: PREVIEW_BOT }, { path: '/?lat=43.65&lng=-79.38&z=11' }];
}

/** The headers that must match: vercel.json's own and the ones a page's behaviour depends on. */
export const COMPARED_HEADERS = ['location', 'content-type', ...new Set(vercel.headers.flatMap(h => (h as unknown as { headers: { key: string }[] }).headers.map(x => x.key.toLowerCase())))]
  .filter(h => h !== 'x-robots-tag');

export interface Answer { status: number; headers: Record<string, string> }

/** One request every this many ms per host: Vercel's firewall challenges a fast burst from one address (HTTP 429). */
export const PACE_MS = 1500;

async function ask(origin: string, probe: Probe): Promise<Answer> {
  const res = await fetch(`${origin}${probe.path}`, { redirect: 'manual', headers: probe.userAgent ? { 'User-Agent': probe.userAgent } : {}, signal: AbortSignal.timeout(30_000) });
  await res.arrayBuffer();
  if (res.status === 429 && res.headers.get('x-vercel-mitigated')) {
    throw new Error(`${origin} answered with Vercel's bot challenge (429) at ${probe.path}: this address is being challenged, so the live answers can't be read from here. Try again later or from another runner.`);
  }
  const headers: Record<string, string> = {};
  for (const name of COMPARED_HEADERS) {
    const v = res.headers.get(name);
    if (v != null) headers[name] = name === 'location' ? v.replace(origin, '') : name === 'content-type' ? v.toLowerCase().replace(/\s+/g, '') : v;
  }
  return { status: res.status, headers };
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

async function main(): Promise<void> {
  const arg = (name: string) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
  const live = arg('--live') ?? SITE_URL, test = arg('--test') ?? SITE_TEST_ORIGIN;
  const list = probes();
  let bad = 0;
  for (const probe of list) {
    const [a, b] = await Promise.all([ask(live, probe), ask(test, probe)]);
    await new Promise(resolve => setTimeout(resolve, PACE_MS));
    const diff = differences(a, b);
    if (diff.length) { bad++; console.log(`DIFF ${probe.path}${probe.userAgent ? ' (preview bot)' : ''}: ${diff.join('; ')}`); }
  }
  console.log(`${list.length - bad} of ${list.length} addresses answer the same on ${test} as on ${live}.`);
  if (bad) process.exit(1);
}

if (process.argv[1]?.endsWith('site-compare.ts')) await main();

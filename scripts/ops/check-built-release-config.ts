/**
 * CIV-5946 (Atlas-Internal#1848): publish-built-release publishes a release with the config files of a commit someone
 * names (config_ref). Given the wrong commit (run 49496216334 was given 6cf9b41, the commit the refresh started from,
 * not its config pull request #2399), the publish reads the old feed dates and the gate holds a false "expired"
 * (cata-state-college, service ended 20261213). This refuses that commit before the publish: every agency file in the
 * release that records the feed it was built from (builtFrom.feed) must match the config's lastFeedContentKey.
 *
 * Read-only: reads the first kilobyte of each agency file in the release (builtFrom is written before the features)
 * and config/agencies in the working tree.
 *
 *   npx tsx scripts/ops/check-built-release-config.ts <release-id>
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface BuiltStamp { feed?: string; runId?: string }

/** The builtFrom stamp at the head of an agency file, or null when the file carries none. */
export function builtStampOf(head: string): BuiltStamp | null {
  const m = head.match(/"builtFrom":(\{[^{}]*\})/);
  if (!m) return null;
  try { return JSON.parse(m[1]) as BuiltStamp; } catch { return null; }
}

/** Agencies whose release file was built from a feed the config doesn't record (missing key counts: the config is older). */
export function configMismatches(stamps: ReadonlyMap<string, BuiltStamp | null>, contentKeyOf: (slug: string) => string | null): string[] {
  const out: string[] = [];
  for (const [slug, stamp] of stamps) {
    if (stamp?.feed && stamp.feed !== contentKeyOf(slug)) out.push(slug);
  }
  return out.sort();
}

async function main(): Promise<void> {
  const releaseId = process.argv[2];
  if (!releaseId || !/^release-[a-z0-9]+$/.test(releaseId)) throw new Error('Usage: check-built-release-config.ts <release-id>');
  const base = (process.env.R2_PUBLIC_URL ?? '').replace(/\/$/, '');
  if (!base) throw new Error('R2_PUBLIC_URL is not set');
  const dir = 'config/agencies';
  const configs = new Map<string, Record<string, unknown>>();
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.json') && f !== 'order.json') configs.set(f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8')));
  }
  const slugs = [...configs.keys()];
  const stamps = new Map<string, BuiltStamp | null>();
  await Promise.all(Array.from({ length: 12 }, async (_, w) => {
    for (let i = w; i < slugs.length; i += 12) {
      const res = await fetch(`${base}/atlas/releases/${releaseId}/agencies/${slugs[i]}.json`, { headers: { Range: 'bytes=0-1023' } });
      if (res.ok || res.status === 206) stamps.set(slugs[i], builtStampOf(await res.text()));
    }
  }));
  const keyOf = (slug: string) => (typeof configs.get(slug)?.lastFeedContentKey === 'string' ? configs.get(slug)!.lastFeedContentKey as string : null);
  const bad = configMismatches(stamps, keyOf);
  const stamped = [...stamps.values()].filter(s => s?.feed).length;
  if (bad.length) {
    const runs = [...new Set(bad.map(s => stamps.get(s)?.runId).filter(Boolean))];
    console.error(`::error::config_ref isn't the config ${releaseId} was built from: ${bad.length} agencies' files were built from a feed `
      + `this config doesn't record (${bad.join(', ')}). Use the head commit of the config pull request opened by the refresh `
      + `that built it${runs.length ? ` (run ${runs.join(', ')})` : ''}, not the commit the refresh started from.`);
    process.exit(1);
  }
  console.log(`config matches ${releaseId}: ${stamped} agency files name their feed, all recorded in this config.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}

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
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { fetchHead } from '../../shared/fetchHead';
import { releaseAgenciesPrefix, releasePrefixOf } from '../../shared/rules/paths';

export interface BuiltStamp { feed?: string; runId?: string }

/** The builtFrom stamp at the head of an agency file, or null when the file carries none. */
export function builtStampOf(head: string): BuiltStamp | null {
  const m = head.match(/"builtFrom":(\{[^{}]*\})/);
  if (!m) return null;
  try { return JSON.parse(m[1]) as BuiltStamp; } catch { return null; }
}

/**
 * Agencies whose release file was built from a feed the config doesn't record (`wrong`), and those it can't tell for
 * (`unrecorded`). CIV-7787: until CIV-7788 a rebuild named the feed in every file but recorded nothing in the config, so an
 * agency no refresh or rebuild has recorded since (73 on December 28) has no key in any commit. No key means the config is older only when main's does
 * record the file's feed.
 */
export function configMismatches(
  stamps: ReadonlyMap<string, BuiltStamp | null>, contentKeyOf: (slug: string) => string | null, mainKeyOf: (slug: string) => string | null,
): { wrong: string[]; unrecorded: string[] } {
  const wrong: string[] = [], unrecorded: string[] = [];
  for (const [slug, stamp] of stamps) {
    if (!stamp?.feed) continue;
    const key = contentKeyOf(slug);
    if (key === stamp.feed) continue;
    (key || mainKeyOf(slug) === stamp.feed ? wrong : unrecorded).push(slug);
  }
  return { wrong: wrong.sort(), unrecorded: unrecorded.sort() };
}

const contentKeyIn = (config: Record<string, unknown> | undefined): string | null => (typeof config?.lastFeedContentKey === 'string' ? config.lastFeedContentKey : null);

/** The feed main's config records for an agency, null when it records none or main doesn't have the agency. */
function mainContentKey(dir: string, slug: string): string | null {
  const path = `${dir}/${slug}.json`;
  if (!execFileSync('git', ['ls-tree', '--name-only', 'origin/main', path], { encoding: 'utf8' }).trim()) return null;
  return contentKeyIn(JSON.parse(execFileSync('git', ['show', `origin/main:${path}`], { encoding: 'utf8' })) as Record<string, unknown>);
}

/**
 * CIV-6659: why the fetches can't vouch for the release, or null. A 404 is an agency the release doesn't carry (hidden,
 * failed), but other failures, or no file read at all (a wrong release id or R2_PUBLIC_URL), mean nothing was checked.
 */
export function fetchProblem(read: number, failures: ReadonlyMap<string, string>): string | null {
  const other = [...failures].filter(([, why]) => why !== '404');
  if (other.length) return `${other.length} agency files couldn't be read (${other.slice(0, 5).map(([slug, why]) => `${slug}: ${why}`).join(', ')}${other.length > 5 ? ', ...' : ''}).`;
  if (!read) return `no agency file in the release could be read (${failures.size} not found). Check the release id and R2_PUBLIC_URL.`;
  return null;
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
  // CIV-6370: an agency the release's manifest takes from an earlier release (agencyReuse) is read there.
  const manifest = await fetch(`${base}/${releasePrefixOf({ releaseId })}/manifest.json`).then(r => (r.ok ? r.json() as Promise<Partial<AgencyFilePointer>> : null)).catch(() => null);
  const pointer: AgencyFilePointer = { releaseId, agencyPrefix: releaseAgenciesPrefix(releaseId), agencyReuse: manifest?.agencyReuse };
  const failures = new Map<string, string>();
  await Promise.all(Array.from({ length: 12 }, async (_, w) => {
    for (let i = w; i < slugs.length; i += 12) {
      try {
        const res = await fetchHead(`${base}/${agencyFileKey(pointer, slugs[i])}`, 1024);
        if (res.ok || res.status === 206) stamps.set(slugs[i], builtStampOf((await res.text()).slice(0, 1024)));
        else failures.set(slugs[i], String(res.status));
      } catch (e) {
        failures.set(slugs[i], e instanceof Error ? e.message : String(e));
      }
    }
  }));
  const problem = fetchProblem(stamps.size, failures);
  if (problem) {
    console.error(`::error::can't check ${releaseId}'s config: ${problem}`);
    process.exit(1);
  }
  const { wrong: bad, unrecorded } = configMismatches(stamps, slug => contentKeyIn(configs.get(slug)), slug => mainContentKey(dir, slug));
  if (unrecorded.length) console.log(`::warning::${unrecorded.length} agencies' configs record no feed, here or on main, so they weren't checked: ${unrecorded.join(', ')}.`);
  const stamped = [...stamps.values()].filter(s => s?.feed).length;
  if (bad.length) {
    const runs = [...new Set(bad.map(s => stamps.get(s)?.runId).filter(Boolean))];
    console.error(`::error::config_ref isn't the config ${releaseId} was built from: ${bad.length} agencies' files were built from a feed `
      + `this config doesn't record (${bad.join(', ')}). Use the head commit of the config pull request opened by the refresh `
      + `that built it${runs.length ? ` (run ${runs.join(', ')})` : ''}, not the commit the refresh started from.`);
    process.exit(1);
  }
  console.log(`config matches ${releaseId}: ${stamped} agency files name their feed, ${stamped - unrecorded.length} of them recorded in this config.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}

/**
 * CIV-5946 (Atlas-Internal#1848): publish-built-release publishes a release with the config files of a commit someone
 * names (config_ref). Given the wrong commit (run 49496216334 was given 6cf9b41, the commit the refresh started from,
 * not its config pull request #2399), the publish reads the old feed dates and the gate holds a false "expired"
 * (cata-state-college, service ended 20261213). This refuses that commit before the publish: every agency file in the
 * release that records the feed it was built from (builtFrom.feed) must match the config's lastFeedContentKey.
 *
 * Read-only: reads the start of each agency file in the release, up to its stamp (builtFrom is written before the features,
 * but after any service carried over from another week, CIV-7783), and config/agencies in the working tree.
 *
 *   npx tsx scripts/ops/check-built-release-config.ts <release-id>
 */
import '../../shared/count-reads.mjs';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { fetchHead } from '../../shared/fetchHead';
import { releaseAgenciesPrefix, releasePrefixOf } from '../../shared/rules/paths';
import { readsPastStamp, STAMP_BYTES } from '../../pipeline/releaseCodeVersions';

export interface BuiltStamp { feed?: string; runId?: string }

/** The builtFrom stamp at the head of an agency file, or null when the file carries none. */
export function builtStampOf(head: string): BuiltStamp | null {
  const m = head.match(/"builtFrom":(\{[^{}]*\})/);
  if (!m) return null;
  try { return JSON.parse(m[1]) as BuiltStamp; } catch { return null; }
}

/**
 * A file's stamp, or null when it has none. CIV-7783: only the first kilobyte was read, so an agency with carried-over service
 * before its stamp (the TTC, Edmonton) passed unchecked. A file cut off before its stamp and its routes throws, so it is
 * reported as unread; `status` is set when the file isn't there or refused.
 */
export async function readStamp(url: string, head: typeof fetchHead = fetchHead): Promise<{ stamp: BuiltStamp | null } | { status: number }> {
  for (const bytes of STAMP_BYTES) {
    const res = await head(url, bytes);
    if (!res.ok) return { status: res.status };
    const text = (await res.text()).slice(0, bytes);
    if (readsPastStamp(text)) return { stamp: builtStampOf(text) };
  }
  throw new Error(`no build stamp or routes in the first ${STAMP_BYTES.at(-1)} bytes`);
}

/** The log line naming the agencies whose file names no feed, so they can't be checked; null when every one does. */
export function noFeedLine(stamps: ReadonlyMap<string, BuiltStamp | null>): string | null {
  const none = [...stamps].filter(([, s]) => !s?.feed).map(([slug]) => slug).sort();
  return none.length ? `${none.length} agency files name no feed, so they weren't checked: ${none.join(', ')}.` : null;
}

/**
 * Agencies whose release file was built from a feed the config doesn't record (`wrong`), and those it can't tell for
 * (`unrecorded`). CIV-7787: until CIV-7788 a rebuild named the feed in every file but recorded nothing in the config, so an
 * agency no refresh or rebuild has recorded since (73 on December 28) has no key in any commit. No key means the config is older only when a
 * newer one (main's, or the refresh's pull request not merged yet, CIV-7783) does record the file's feed.
 */
export function configMismatches(
  stamps: ReadonlyMap<string, BuiltStamp | null>, contentKeyOf: (slug: string) => string | null, newerKeysOf: (slug: string) => ReadonlyArray<string | null>,
): { wrong: string[]; unrecorded: string[] } {
  const wrong: string[] = [], unrecorded: string[] = [];
  for (const [slug, stamp] of stamps) {
    if (!stamp?.feed) continue;
    const key = contentKeyOf(slug);
    if (key === stamp.feed) continue;
    (key || newerKeysOf(slug).includes(stamp.feed) ? wrong : unrecorded).push(slug);
  }
  return { wrong: wrong.sort(), unrecorded: unrecorded.sort() };
}

const contentKeyIn = (config: Record<string, unknown> | undefined): string | null => (typeof config?.lastFeedContentKey === 'string' ? config.lastFeedContentKey : null);

/** Where a newer config may be: main, and the branch of the refresh's pull request (refresh-feeds.yml) while it is open. */
const NEWER_REFS = ['origin/main', 'origin/automation/weekly-gtfs-refresh'];
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });

/** The feed the config at `ref` records for an agency, null when it records none or doesn't have the agency. */
function contentKeyAt(ref: string, path: string): string | null {
  if (!git('ls-tree', '--name-only', ref, path).trim()) return null;
  return contentKeyIn(JSON.parse(git('show', `${ref}:${path}`)) as Record<string, unknown>);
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
        const read = await readStamp(`${base}/${agencyFileKey(pointer, slugs[i])}`);
        if ('stamp' in read) stamps.set(slugs[i], read.stamp); else failures.set(slugs[i], String(read.status));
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
  const unchecked = noFeedLine(stamps);
  if (unchecked) console.log(`::warning::${unchecked}`);
  const refs = NEWER_REFS.filter(ref => ref === 'origin/main' || git('branch', '-r', '--list', ref).trim());
  const { wrong: bad, unrecorded } = configMismatches(stamps, slug => contentKeyIn(configs.get(slug)), slug => refs.map(ref => contentKeyAt(ref, `${dir}/${slug}.json`)));
  if (unrecorded.length) console.log(`::warning::${unrecorded.length} agencies' configs record no feed here, and no newer config records the one their file names, so they weren't checked: ${unrecorded.join(', ')}.`);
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

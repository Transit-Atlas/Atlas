/**
 * CIV-5946 (Atlas-Internal#1848): publish-built-release publishes a release with the config files of a commit someone
 * names (config_ref). Given the wrong commit (run 49496216334 was given 6cf9b41, the commit the refresh started from,
 * not its config pull request #2399), the publish reads the old feed dates and the gate holds a false "expired"
 * (cata-state-college, service ended 20261213). This refuses that commit before the publish: every agency file in the
 * release that records the feed it was built from (builtFrom.feed) must match the config's lastFeedContentKey.
 *
 * Read-only: reads each agency file in the release and config/agencies in the working tree. CIV-7816: from storage itself, since the
 * public address answers GitHub's machines 429 when busy. With ATLAS_RELEASE_READS set the files stay on disk, where the publish that
 * follows finds them. Which release holds each file comes from the manifest the publish itself uses (tmp/atlas-release-manifest.json).
 *
 *   npx tsx scripts/ops/check-built-release-config.ts <release-id>
 */
import '../../shared/count-reads.mjs';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { agencyFileKey, type AgencyFilePointer } from '../../shared/agencyReuse';
import { r2Get } from '../../pipeline/r2';
import { readsPastStamp } from '../../pipeline/releaseCodeVersions';
import { publicCatalogSlugs } from '../../pipeline/releaseGuard';
import { keptOnDisk } from '../../pipeline/releaseReadsOnDisk';

export interface BuiltStamp { feed?: string; runId?: string }

/** The builtFrom stamp at the head of an agency file, or null when the file carries none. */
export function builtStampOf(head: string): BuiltStamp | null {
  const m = head.match(/"builtFrom":(\{[^{}]*\})/);
  if (!m) return null;
  try { return JSON.parse(m[1]) as BuiltStamp; } catch { return null; }
}

type Get = (key: string) => Promise<string | null>;

/** What reading the release's agency files gave: each file's stamp, the agencies with no file there, and the agencies whose file couldn't be read. */
export interface ReadStamps { stamps: Map<string, BuiltStamp | null>; missing: string[]; unread: Map<string, { key: string; why: string }> }

/**
 * Reads every agency's file where the release has it. A file that isn't there is told apart from one storage refused or that
 * holds neither a stamp nor routes: either of those means the check can't vouch for the release.
 */
export async function readStamps(slugs: readonly string[], pointer: AgencyFilePointer, get: Get): Promise<ReadStamps> {
  const out: ReadStamps = { stamps: new Map(), missing: [], unread: new Map() };
  await Promise.all(Array.from({ length: 6 }, async (_, w) => {
    for (let i = w; i < slugs.length; i += 6) {
      const slug = slugs[i], key = agencyFileKey(pointer, slug);
      try {
        const text = await get(key);
        if (text !== null && !readsPastStamp(text)) throw new Error('no build stamp or routes in it');
        if (text !== null) out.stamps.set(slug, builtStampOf(text));
        // The manifest says an earlier release holds it, so it must be there.
        else if (pointer.agencyReuse?.[slug]) out.unread.set(slug, { key, why: "isn't there, but the release's manifest names it" });
        else out.missing.push(slug);
      } catch (e) {
        out.unread.set(slug, { key, why: e instanceof Error ? e.message : String(e) });
      }
    }
  }));
  out.missing.sort();
  return out;
}

/** CIV-7857: agencies as this check's lines give them. Its log is public, so one that isn't on the public site is only counted. */
export function publicNames(slugs: readonly string[], publicSlugs: ReadonlySet<string>): string {
  const named = slugs.filter(slug => publicSlugs.has(slug)), hidden = slugs.length - named.length;
  return [...named, ...(hidden ? [`${hidden} not on the public site`] : [])].join(', ');
}

/** The log line naming the agencies whose file names no feed, so they can't be checked; null when every one does. */
export function noFeedLine(stamps: ReadonlyMap<string, BuiltStamp | null>, publicSlugs: ReadonlySet<string>): string | null {
  const none = [...stamps].filter(([, s]) => !s?.feed).map(([slug]) => slug).sort();
  return none.length ? `${none.length} agency files name no feed, so they weren't checked: ${publicNames(none, publicSlugs)}.` : null;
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
 * CIV-6659: why the reads can't vouch for the release, or null. An agency the release doesn't carry (hidden, failed) has no file, but a
 * file that couldn't be read, or no file read at all (a wrong release id), means something wasn't checked.
 */
export function readProblem({ stamps, missing, unread }: ReadStamps, publicSlugs: ReadonlySet<string>): string | null {
  if (unread.size) {
    const named = [...unread].filter(([slug]) => publicSlugs.has(slug)), hidden = unread.size - named.length;
    const said = [...named.slice(0, 5).map(([, { key, why }]) => `${key}: ${why}`), ...(named.length > 5 ? ['...'] : []), ...(hidden ? [`${hidden} not on the public site`] : [])];
    return `${unread.size} agency files couldn't be read (${said.join('; ')}).`;
  }
  if (!stamps.size) return `no agency file is in the release (${missing.length} looked for). Check the release id.`;
  return null;
}

/** The log line for the agencies with no file in the release; hidden ones are only counted, since the log is public. Null when there are none. */
export function missingLine(missing: readonly string[], publicSlugs: ReadonlySet<string>): string | null {
  return missing.length ? `${missing.length} agencies have no file in this release, so they weren't checked: ${publicNames(missing, publicSlugs)}.` : null;
}

/** The release's own list of which release holds each agency's file, as the publish uses it. Stops when it is another release's. */
export function pointerFrom(text: string, releaseId: string): AgencyFilePointer {
  const manifest = JSON.parse(text) as Partial<AgencyFilePointer>;
  if (manifest.releaseId !== releaseId || !manifest.agencyPrefix) throw new Error(`the manifest is ${manifest.releaseId ?? 'no release'}'s, not ${releaseId}'s`);
  return manifest as AgencyFilePointer;
}

async function main(): Promise<void> {
  const releaseId = process.argv[2];
  if (!releaseId || !/^release-[a-z0-9]+$/.test(releaseId)) throw new Error('Usage: check-built-release-config.ts <release-id>');
  const dir = 'config/agencies';
  const configs = new Map<string, Record<string, unknown>>();
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.json') && f !== 'order.json') configs.set(f.slice(0, -5), JSON.parse(readFileSync(join(dir, f), 'utf8')));
  }
  const read = await readStamps([...configs.keys()], pointerFrom(readFileSync('tmp/atlas-release-manifest.json', 'utf8'), releaseId), keptOnDisk(r2Get));
  const { agencies } = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as { agencies: Array<Record<string, unknown>> };
  const publicSlugs = new Set(publicCatalogSlugs(agencies));
  const problem = readProblem(read, publicSlugs);
  if (problem) {
    console.error(`::error::can't check ${releaseId}'s config: ${problem}`);
    process.exit(1);
  }
  const { stamps } = read;
  const missing = missingLine(read.missing, publicSlugs);
  if (missing) console.log(missing);
  const unchecked = noFeedLine(stamps, publicSlugs);
  if (unchecked) console.log(`::warning::${unchecked}`);
  const refs = NEWER_REFS.filter(ref => ref === 'origin/main' || git('branch', '-r', '--list', ref).trim());
  const { wrong: bad, unrecorded } = configMismatches(stamps, slug => contentKeyIn(configs.get(slug)), slug => refs.map(ref => contentKeyAt(ref, `${dir}/${slug}.json`)));
  if (unrecorded.length) console.log(`::warning::${unrecorded.length} agencies' configs record no feed here, and no newer config records the one their file names, so they weren't checked: ${publicNames(unrecorded, publicSlugs)}.`);
  const stamped = [...stamps.values()].filter(s => s?.feed).length;
  if (bad.length) {
    const runs = [...new Set(bad.map(s => stamps.get(s)?.runId).filter(Boolean))];
    console.error(`::error::config_ref isn't the config ${releaseId} was built from: ${bad.length} agencies' files were built from a feed `
      + `this config doesn't record (${publicNames(bad, publicSlugs)}). Use the head commit of the config pull request opened by the refresh `
      + `that built it${runs.length ? ` (run ${runs.join(', ')})` : ''}, not the commit the refresh started from.`);
    process.exit(1);
  }
  console.log(`config matches ${releaseId}: ${stamped} agency files name their feed, ${stamped - unrecorded.length} of them recorded in this config.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}

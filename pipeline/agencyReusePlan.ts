/**
 * CIV-6370 phase 2: which agencies' files a release uploads, and which it takes from the release before it.
 *
 * Every release used to upload all of its agencies' files (about 6.7k) though most matched the release before apart from
 * the release stamp. An agency whose files are all the same as where the live release serves them (same file names, and
 * the same JSON once the stamp is left out) is not uploaded: the new manifest names, in `agencyReuse`, the release whose
 * agencies/ folder holds them (shared/agencyReuse.ts), and every reader follows that. The holder carries over: an agency
 * the live release already takes from an older one is taken from that same older one. Pure apart from the `list` and `get`
 * it is handed; build-pmtiles does the R2 calls and only uses the plan with ATLAS_AGENCY_REUSE=1 (agencyReuseEnabled).
 */
import { agencyHolder, agencyPrefixFor, agencySlugOfFile, type AgencyFilePointer } from '../shared/agencyReuse.js';
import { RELEASE_STAMP_FIELD } from './releaseGuard.js';

export interface AgencyReusePlan {
  /** File names (in the release's agencies/ folder) to upload. */
  send: string[];
  /** Slug -> the release whose agencies/ folder already holds that agency's files, for the agencies not uploaded. */
  reuse: Record<string, string>;
  /** Files not uploaded (those of the reused agencies). */
  kept: number;
}

/**
 * An agency file's JSON with the stamps that differ on every build left out, as text, for comparing two releases' copies:
 * the release stamp, and the commit and run in builtFrom (pipeline/agencyFeeds.ts buildStamp). Without the second, no
 * file ever matched the live copy (dry run 50571952150 reused 11 of 6,690). builtFrom's feed key stays compared: it names
 * the zip the file was read from, which History checks against. A reused file keeps the older build's commit and run,
 * which is where it was really built.
 */
export function stampFree(text: string): string {
  const data = JSON.parse(text) as unknown;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const d = data as Record<string, unknown>;
    delete d[RELEASE_STAMP_FIELD];
    if (d.builtFrom && typeof d.builtFrom === 'object') {
      const { commit: _commit, runId: _runId, ...rest } = d.builtFrom as Record<string, unknown>;
      d.builtFrom = rest;
    }
  }
  return JSON.stringify(data);
}

export interface AgencyReuseSources {
  /** The file names a release's agencies/ folder holds (listed once per holder). */
  list: (agencyPrefix: string) => Promise<string[]>;
  /** A file's text, or null when it isn't there. */
  get: (key: string) => Promise<string | null>;
  /** Runs the comparisons a few at a time. */
  runWithConcurrency: <T>(tasks: Array<() => Promise<T>>, limit: number) => Promise<T[]>;
}

/**
 * The plan for a build whose files are `built` (file name -> text loader), against `previous` (the live pointer; null when
 * there is none, so everything is sent). An agency is reused only when its holder lists exactly the same file names and
 * every one matches stamp-free; anything unreadable counts as changed, so it is uploaded rather than served missing.
 */
export async function planAgencyReuse(
  built: ReadonlyMap<string, () => string>,
  previous: AgencyFilePointer | null,
  sources: AgencyReuseSources,
  concurrency = 8,
): Promise<AgencyReusePlan> {
  const bySlug = new Map<string, string[]>();
  const loose: string[] = [];
  for (const name of built.keys()) {
    const slug = agencySlugOfFile(name);
    if (slug) bySlug.set(slug, [...(bySlug.get(slug) ?? []), name]); else loose.push(name);
  }
  const plan: AgencyReusePlan = { send: [...loose], reuse: {}, kept: 0 };
  if (!previous) {
    plan.send = [...built.keys()].sort();
    return plan;
  }
  const listings = new Map<string, Promise<Map<string, string[]>>>();
  const listingOf = (prefix: string) => {
    if (!listings.has(prefix)) {
      listings.set(prefix, sources.list(prefix).then(names => {
        const out = new Map<string, string[]>();
        for (const n of names) { const s = agencySlugOfFile(n); if (s) out.set(s, [...(out.get(s) ?? []), n]); }
        return out;
      }));
    }
    return listings.get(prefix)!;
  };
  const sameFiles = async (slug: string, names: string[]): Promise<boolean> => {
    const prefix = agencyPrefixFor(previous, slug);
    const held = (await listingOf(prefix)).get(slug) ?? [];
    if (held.length !== names.length || !names.every(n => held.includes(n))) return false;
    for (const n of names) {
      const text = await sources.get(`${prefix}/${n}`);
      if (text == null) return false;
      try {
        const own = built.get(n)!();
        if (text === own) continue; // a timetable has no stamp, so an unchanged one matches as it is
        if (stampFree(text) !== stampFree(own)) return false;
      } catch {
        return false;
      }
    }
    return true;
  };
  const results = await sources.runWithConcurrency(
    [...bySlug].map(([slug, names]) => async () => ({ slug, names, same: await sameFiles(slug, names) })),
    concurrency,
  );
  for (const { slug, names, same } of results) {
    if (same) { plan.reuse[slug] = agencyHolder(previous, slug); plan.kept += names.length; } else plan.send.push(...names);
  }
  plan.send.sort();
  return plan;
}

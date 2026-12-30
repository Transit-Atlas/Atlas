/**
 * CIV-7517: after every agency in a refresh is done, each route shown once (pipeline/shownOnce.ts) is checked on the two files
 * the release now holds, and an agency whose answer changed is built again from its own file. The agency that gains the route
 * is always built before the other loses it, so a build that fails leaves the route under both. If one would still end up under
 * neither (its usual file lost it and the other can't be built with it), both agencies keep their live files and the rest go out.
 */
import { liveBaselinePointer } from '../releaseDiffBaseline.js';
import { AGENCY_ARTIFACT_SUFFIXES } from '../runArtifacts.js';
import { AGENCY_FILE_SUFFIXES, agencyFileKey, TIMETABLE_SUFFIX } from '../../shared/agencyReuse.js';
import { readReleaseTimetable } from '../../shared/releaseTimetable.js';
import { hidesRoute, readRouteCopy, setHidden, shownOncePairs, shownOnceVerdict, type RouteCopy, type ShownOnceAgency, type ShownOncePair, type ShownOnceVerdict } from '../shownOnce.js';

/** CIV-7517: the agencies with a route shown once, and the file this run built each from (a run that writes nothing doesn't archive it). */
export const shownOnceZips = new Map<string, Buffer | null>();

export interface SettleDeps<A extends ShownOnceAgency> {
  /** The zip the agency's published files were built from. */
  zipOf: (agency: A) => Promise<Buffer | null>;
  todayYmd: (agency: A) => string;
  /** Builds the agency again from that zip with its settings as they are now; false when its files weren't replaced. */
  rebuild: (agency: A, zip: Buffer) => Promise<boolean>;
  /** Puts the agency's live files and settings back as they were before the run; false when it couldn't. */
  keepLive: (agency: A) => Promise<boolean>;
  read?: (zip: Buffer, route: string, todayYmd: string) => Promise<RouteCopy>;
}
export interface SettleResult {
  rebuilt: string[];
  /** Routes shown under both agencies, or that couldn't be checked: Strategy looks at each. */
  toLookAt: string[];
  /** Agencies put back on their live files because a route would have been under neither of two. */
  keptLive: string[];
  /** Routes still under neither agency because the live files couldn't be put back: the release must not go out. */
  neither: Array<{ slug: string; text: string }>;
}

export async function settleShownOnce<A extends ShownOnceAgency>(agencies: readonly A[], refreshed: ReadonlySet<string>, deps: SettleDeps<A>): Promise<SettleResult> {
  const result: SettleResult = { rebuilt: [], toLookAt: [], keptLive: [], neither: [] };
  const bySlug = new Map(agencies.map(a => [a.slug, a]));
  const read = deps.read ?? readRouteCopy;
  const name = (p: ShownOncePair) => `route ${p.route} (${p.usual} and ${p.other})`;
  const checked: Array<{ pair: ShownOncePair; usual: A; other: A; verdict: ShownOnceVerdict; zips: Map<string, Buffer>; trips: Map<string, number> }> = [];
  for (const pair of shownOncePairs(agencies)) {
    if (!refreshed.has(pair.usual) && !refreshed.has(pair.other)) continue;
    const usual = bySlug.get(pair.usual), other = bySlug.get(pair.other);
    if (!usual || !other) { result.toLookAt.push(`${name(pair)}: one of the two agencies isn't in the index`); continue; }
    try {
      const [usualZip, otherZip] = [await deps.zipOf(usual), await deps.zipOf(other)];
      if (!usualZip || !otherZip) throw new Error(`${usualZip ? pair.other : pair.usual}'s file couldn't be read`);
      const [a, b] = [await read(usualZip, pair.route, deps.todayYmd(usual)), await read(otherZip, pair.route, deps.todayYmd(other))];
      const verdict = shownOnceVerdict(a, b, [deps.todayYmd(usual), deps.todayYmd(other)].sort()[0]);
      checked.push({ pair, usual, other, verdict, zips: new Map([[usual.slug, usualZip], [other.slug, otherZip]]), trips: new Map([[usual.slug, a.trips.length], [other.slug, b.trips.length]]) });
    } catch (error) {
      result.toLookAt.push(`${name(pair)}: not checked, left as it was (${error instanceof Error ? error.message : error})`);
    }
  }
  // Gains first, then the copies to hide, each agency built once per step.
  for (const hide of [false, true]) {
    const work = new Map<A, typeof checked>();
    for (const c of checked) {
      for (const [agency, partner, side] of [[c.usual, c.other, 'usual'], [c.other, c.usual, 'other']] as const) {
        const shows = c.verdict.show === 'both' || c.verdict.show === side;
        if (shows === hide || hidesRoute(agency, c.pair.route) === hide) continue;
        if (hide && hidesRoute(partner, c.pair.route)) continue; // the partner's build failed: this copy stays
        work.set(agency, [...(work.get(agency) ?? []), c]);
      }
    }
    for (const [agency, changes] of work) {
      const before = structuredClone(agency);
      for (const c of changes) setHidden(agency, c.pair, hide, `${deps.todayYmd(agency).slice(0, 4)}-${deps.todayYmd(agency).slice(4, 6)}-${deps.todayYmd(agency).slice(6, 8)}`);
      const done = await deps.rebuild(agency, changes[0].zips.get(agency.slug)!).catch(() => false);
      if (done) { result.rebuilt.push(agency.slug); continue; }
      for (const key of Object.keys(agency)) delete (agency as unknown as Record<string, unknown>)[key];
      Object.assign(agency, before);
    }
  }
  for (const { pair, usual, other, verdict, trips } of checked) {
    const under = [usual, other].filter(a => !hidesRoute(a, pair.route) && trips.get(a.slug)! > 0);
    const inAFile = [...trips.values()].some(n => n > 0);
    if (!under.length && inAFile) {
      const text = `${name(pair)}: would have been under neither agency, because the build that puts it back failed (${verdict.why})`;
      const back = await Promise.all(linkedAgencies(usual, agencies).map(async a => ({ slug: a.slug, ok: await deps.keepLive(a).catch(() => false) })));
      const failed = back.filter(b => !b.ok).map(b => b.slug);
      if (failed.length) result.neither.push({ slug: failed[0], text: `${text}; the live files of ${failed.join(' and ')} couldn't be put back` });
      else {
        result.keptLive = [...new Set([...result.keptLive, ...back.map(b => b.slug)])];
        result.toLookAt.push(`${text}. ${back.map(b => b.slug).join(' and ')} keep the files that were live before this run`);
      }
    }
    else if (under.length !== 1 || verdict.show === 'both') result.toLookAt.push(`${name(pair)}: shown under ${under.map(a => a.slug).join(' and ') || 'neither, and in neither file'}; ${verdict.why}`);
    else console.log(`  ${name(pair)}: shown under ${under[0].slug}; ${verdict.why}`);
  }
  return result;
}

/** The agencies joined to this one by routes shown once, itself included: put back together, so none is left counting on another's new files. */
function linkedAgencies<A extends ShownOnceAgency>(agency: A, agencies: readonly A[]): A[] {
  const slugs = new Set([agency.slug]);
  const pairs = shownOncePairs(agencies);
  for (let size = 0; size !== slugs.size;) {
    size = slugs.size;
    for (const p of pairs) if (slugs.has(p.usual) || slugs.has(p.other)) { slugs.add(p.usual); slugs.add(p.other); }
  }
  return agencies.filter(a => slugs.has(a.slug));
}

/** The agency files a release has no copy of (the trips and the stops' details), so only the shared ones under atlas/ are there. */
const SHARED_ONLY = AGENCY_ARTIFACT_SUFFIXES.filter(suffix => suffix !== '' && !AGENCY_FILE_SUFFIXES.includes(suffix));
/** What restoreLiveFiles needs that the run replaces, by suffix. */
export type SavedFiles = Readonly<Record<string, string | null>>;

/** An agency's files as they are before the run: those a release has no copy of, and its timetable, which a release from before CIV-7775 lacks too. */
export async function saveBeforeRun(slug: string, get: (key: string) => Promise<string | null>): Promise<SavedFiles> {
  const live = await liveBaselinePointer(get, () => {});
  if (!live) return {};
  const timetable = await readReleaseTimetable(live, slug, get, () => console.log(`  ${slug}: the live map has no timetable of its own, so the shared one is kept in case its files are put back`));
  return Object.fromEntries([[TIMETABLE_SUFFIX, timetable], ...await Promise.all(SHARED_ONLY.map(async suffix => [suffix, await get(`atlas/${slug}${suffix}.json`)] as const))]);
}

/** Copies an agency's files in the live release, and those saved before the run, over the ones this run wrote. Nothing is written unless every file is there to copy. */
export async function restoreLiveFiles(slug: string, saved: SavedFiles, store: { get: (key: string) => Promise<string | null>; put: (key: string, body: string) => Promise<unknown> }): Promise<boolean> {
  const live = await liveBaselinePointer(store.get, () => {});
  if (!live) return false;
  const files = await Promise.all(AGENCY_ARTIFACT_SUFFIXES.map(async suffix => ({ suffix, body: suffix in saved ? saved[suffix] : await store.get(agencyFileKey(live, slug, suffix)) })));
  if (files.some(f => f.body == null)) return false;
  await Promise.all(files.map(f => store.put(`atlas/${slug}${f.suffix}.json`, f.body!)));
  return true;
}

const HOLD_FIELDS = ['heldFeedStart', 'refusedFeedSha256', 'refusedSince', 'refusedConfigKey', 'feedRefreshStatus', 'feedRefreshError', 'feedRefreshErrorAt', 'feedRefreshRetryCount'] as const;
/** What says an agency's newest file is being held. Building again from the file on the map takes it off, though that file is still held. */
export const holdOf = (agency: Partial<Record<(typeof HOLD_FIELDS)[number], unknown>>): object =>
  Object.fromEntries(HOLD_FIELDS.filter(field => agency[field] !== undefined).map(field => [field, agency[field]]));

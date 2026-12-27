/**
 * CIV-7517: after every agency in a refresh is done, each route shown once (pipeline/shownOnce.ts) is checked on the two files
 * the release now holds, and an agency whose answer changed is built again from its own file. The agency that gains the route
 * is always built before the other loses it, so a build that fails leaves the route under both, never under neither.
 */
import { hidesRoute, readRouteCopy, setHidden, shownOncePairs, shownOnceVerdict, type RouteCopy, type ShownOnceAgency, type ShownOncePair, type ShownOnceVerdict } from '../shownOnce.js';

/** CIV-7517: the agencies with a route shown once, and the file this run built each from (a run that writes nothing doesn't archive it). */
export const shownOnceZips = new Map<string, Buffer | null>();

export interface SettleDeps<A extends ShownOnceAgency> {
  /** The zip the agency's published files were built from. */
  zipOf: (agency: A) => Promise<Buffer | null>;
  todayYmd: (agency: A) => string;
  /** Builds the agency again from that zip with its settings as they are now; false when its files weren't replaced. */
  rebuild: (agency: A, zip: Buffer) => Promise<boolean>;
  read?: (zip: Buffer, route: string, todayYmd: string) => Promise<RouteCopy>;
}
export interface SettleResult {
  rebuilt: string[];
  /** Routes shown under both agencies, or that couldn't be checked: Strategy looks at each. */
  toLookAt: string[];
  /** Routes under neither agency: the release must not go out. */
  neither: Array<{ slug: string; text: string }>;
}

export async function settleShownOnce<A extends ShownOnceAgency>(agencies: readonly A[], refreshed: ReadonlySet<string>, deps: SettleDeps<A>): Promise<SettleResult> {
  const result: SettleResult = { rebuilt: [], toLookAt: [], neither: [] };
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
    if (!under.length && inAFile) result.neither.push({ slug: trips.get(other.slug)! > 0 ? other.slug : usual.slug, text: `${name(pair)}: under neither agency, because the build that puts it back failed (${verdict.why})` });
    else if (under.length !== 1 || verdict.show === 'both') result.toLookAt.push(`${name(pair)}: shown under ${under.map(a => a.slug).join(' and ') || 'neither, and in neither file'}; ${verdict.why}`);
    else console.log(`  ${name(pair)}: shown under ${under[0].slug}; ${verdict.why}`);
  }
  return result;
}

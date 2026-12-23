import type { ShapeProperties, TimePeriod } from '../../shared/cardTypes';
import { PERIOD_MINUTES } from '../../shared/rules/periods';
import { cardGroupLines } from '../../shared/routeCardRows';
import { branchesRunOppositeWays, dirIdNum } from '../../shared/routeBranchGeometry';
import { sharedRunEveryBranchServes, stopIdsEveryBranchServes } from '../../shared/routeCardTrunk';
import { mainStretch } from '../../shared/routeReadingFields';
import { feedPlaceName } from '../../shared/nameCase';
import { cardModelFor, type CardDirectionContext } from './cardLines';
import { isMoreThanOnePlace, publishedStretchStops, stretchRunsOf, type StretchRun, type VisitsAt } from './stretchRuns';
import type { RouteRows } from './routes';

/**
 * One shared stretch in a part of the day: where it runs, its combined frequency and each branch's own. `combined` is the
 * card's own Shared stretch line (cardGroupLines), never a different figure ("the MCP may say more than the app, never
 * something different"); only where the card shows no such line, `combinedAtStop` is the one stop-combining rule read at `at`.
 */
export interface BranchSharedStretch {
  /** The stretch's first and last stop; absent only where the release names neither (readAt and stops instead). */
  from?: string;
  to?: string;
  /** CIV-6665: where the release names no ends, the stop the card's Shared stretch line is read at and how many stops the stretch has. */
  readAt?: string;
  stops?: number;
  /** CIV-6830: some of these branches run the other way, so they share no stretch: `combined` is only the card's line, read at `readAt`. */
  someBranchesRunOppositeWays?: true;
  /** CIV-6873: the branches meet only at the stop `readAt`, so they share no stretch: `combined` is the card's line read there, `combinedAtStop` the buses that leave it. */
  oneStopOnly?: true;
  combined?: { every: string };
  combinedAtStop?: { at: string; trips: number; departures: number; every: string };
  eachBranch: Array<{ branch: string; every: string }>;
}

/** What route_frequency's branch reading needs from the store: a stop's name, and the departure minutes of the route at a stop. */
export interface BranchSharedSource {
  nameOf: (stopId: string) => string | null;
  /** A stop's parent station, where the feed gives one: a stretch between two bays of one station is not a stretch (CIV-6830). */
  parentOf?: (stopId: string) => string | null;
  /** `own` and `other` are the headsigns the route's rows give this direction and the other ones; the source drops a departure only where it is plainly the other way's. */
  startsAt: (stopId: string, stopName: string, headsigns: { own: ReadonlySet<string>; other: ReadonlySet<string> }) => Promise<number[] | null>;
  /** CIV-6873: the route's trips at a stop, to tell which branches run on the stretch. Without it every card row is taken to. */
  visitsAt?: VisitsAt;
  combinedReading: (starts: number[], start: number, end: number) => { trips: number; departures: number; every: string };
}

/**
 * CIV-4789 (Ryan's pick 2026-12-09, "each branch's frequency plus the combined frequency on the shared part"): for a part of the
 * day, each direction of the route card that has a shared stretch and two or more branches gives the stretch's first and last
 * stop, its combined frequency and each branch's own, with no stop named by the user. The branch figures are the card's own
 * lines (cardGroupLines, the one reading route_frequency's cardLines and Live use), the shared stretch's stops the ones every
 * branch serves (stopIdsEveryBranchServes, as the hourly columns' sharedStretch), and the combined figure the card's Shared stretch line, else the one
 * stop-combining rule combined_frequency and stop_frequency use (combinedReading), at the stretch's own reference stop
 * (the one the card and the map read, else the middle of the stretch), only where the card shows no Shared stretch line.
 */
export async function branchSharedFor(r: Pick<RouteRows, 'rows'>, period: TimePeriod, src: BranchSharedSource, context?: CardDirectionContext): Promise<BranchSharedStretch[]> {
  // #1602: with the card's own direction names (cardLines' context), as the card's rows read: without them a row the
  // card labels "511" under its Eastbound heading fell back to "511 · to Direction 1".
  const model = cardModelFor(r, period, context);
  if (!model) return [];
  const window = PERIOD_MINUTES[period as keyof typeof PERIOD_MINUTES];
  const out: BranchSharedStretch[] = [];
  for (const [gi, g] of model.groups.entries()) {
    const cardFeatures = g.rows.map(row => row.feature as ShapeProperties);
    if (!window) continue;
    const lines = cardGroupLines(g, gi, model.limitedWord, false);
    const cardShared = lines.find(l => l.shared);
    // CIV-6665 (#2454): a card Shared stretch line is the direction's main stretch's reading, so its ends are that stretch's
    // own first and last stop (CIV-6491); the stops every branch serves only where the release has no ends. A line with
    // neither (Sound Transit 1 Line: one row southbound) says where it is read and how many stops it has, never no word.
    const main = cardShared ? cardFeatures.map(f => mainStretch(f)).find(m => m != null) ?? null : null;
    // CIV-6873, CIV-6872: a branch whose trips don't run on the stretch is not one of its branches (Kingston 702 via Division); with one
    // branch left there is no shared stretch to name. One that runs it the other way stays, with the opposite-ways words below, as
    // the line's figure can count its buses too.
    const mainStops = main ? publishedStretchStops(r.rows as ShapeProperties[], dirIdNum(g.dirId), main.refStop) : [];
    const station = (id: string) => src.parentOf?.(id) ?? id;
    // The stop's trips of this direction only: a station's platform can hold both ways, so a trip whose headsign only another direction's rows carry is left out.
    const headsignsOf = (same: boolean) => new Set(r.rows.filter(row => (String(row.directionId ?? '0') === String(g.dirId)) === same && row.headsign).map(row => String(row.headsign)));
    const leavingFrom = async (stopId: string, name: string) => {
      const starts = await src.startsAt(stopId, name, { own: headsignsOf(true), other: headsignsOf(false) });
      const reading = starts?.length ? src.combinedReading(starts, window.start, window.end) : null;
      return reading && reading.departures > 0 ? { combinedAtStop: { at: feedPlaceName(name), ...reading } } : {};
    };
    // One stop is no stretch, but the card prints its line, so say what that figure is (CIV-6665): the line's own, and the buses leaving there.
    if (main && !isMoreThanOnePlace(mainStops, main.stops, station)) {
      const at = src.nameOf(main.refStop);
      const branches = lines.filter(l => !l.shared).map(({ label, value }) => ({ branch: label, every: value }));
      if (at) out.push({ readAt: feedPlaceName(at), oneStopOnly: true, combined: { every: cardShared!.value }, ...(await leavingFrom(main.refStop, at)), eachBranch: branches });
      continue;
    }
    const runs: StretchRun[] = main && src.visitsAt && cardFeatures.length >= 2 ? await stretchRunsOf(cardFeatures, { stops: mainStops, size: main.stops, refStop: main.refStop }, dirIdNum(g.dirId), window, src.visitsAt) : cardFeatures.map(() => null);
    const features = cardFeatures.filter((_, i) => runs[i] !== 'off');
    if (features.length < cardFeatures.length && features.length < 2) continue;
    // The card's lines are its rows in order, then its rows with no figure of their own.
    const eachBranch = lines.filter(l => !l.shared).filter((_, i) => runs[i] !== 'off').map(({ label, value }) => ({ branch: label, every: value }));
    // CIV-6680: only a run every branch serves in a row, so branches that split and rejoin are not named as one stretch.
    const ids = features.length >= 2 ? sharedRunEveryBranchServes(features) : [];
    const ends = main?.first && main.last ? [main.first, main.last] : ids.length ? [ids[0], ids[ids.length - 1]] : [];
    const from = ends.length ? src.nameOf(ends[0]) : null, to = ends.length ? src.nameOf(ends[1]) : null;
    // CIV-6830 (#2052): branches that run opposite ways share no stretch. Where the card still prints a Shared stretch line, say
    // only where that line is read and that some branches run the other way; where it doesn't, there is nothing to give.
    if ((runs.includes('on') && runs.includes('opposite')) || branchesRunOppositeWays(features)) {
      const at = main ? src.nameOf(main.refStop) : null;
      if (cardShared && at) out.push({ readAt: feedPlaceName(at), someBranchesRunOppositeWays: true, combined: { every: cardShared.value }, eachBranch });
      continue;
    }
    if (!from || !to || from === to || station(ends[0]) === station(ends[1])) {
      const readAt = main ? src.nameOf(main.refStop) : null;
      if (cardShared && readAt) out.push({ readAt: feedPlaceName(readAt), stops: main!.stops, combined: { every: cardShared.value }, eachBranch });
      continue;
    }
    const stretch = { from: feedPlaceName(from), to: feedPlaceName(to) };
    if (cardShared) { out.push({ ...stretch, combined: { every: cardShared.value }, eachBranch }); continue; }
    const ref = features.map(f => mainStretch(f)?.refStop).find((s): s is string => s != null && ids.includes(s)) ?? ids[Math.floor(ids.length / 2)];
    const refName = src.nameOf(ref);
    out.push({ ...stretch, ...(refName ? await leavingFrom(ref, refName) : {}), eachBranch });
  }
  return out;
}

/**
 * #1679: each direction's card Shared stretch line in a part of the day, with the stops the stretch covers (every branch
 * serves them, stopIdsEveryBranchServes) and the line's own value, so combined_frequency can say when its reading of a
 * stretch differs from the card's. Only directions whose card shows a Shared stretch line.
 */
export function cardSharedStretches(r: Pick<RouteRows, 'rows'>, period: TimePeriod, context?: CardDirectionContext): Array<{ stopIds: ReadonlySet<string>; every: string; unevenRange?: { low: number; high: number } }> {
  const model = cardModelFor(r, period, context);
  if (!model) return [];
  return model.groups.flatMap((g, gi) => {
    const features = g.rows.map(row => row.feature as ShapeProperties);
    if (features.length < 2) return [];
    const shared = cardGroupLines(g, gi, model.limitedWord, false).find(l => l.shared);
    // CIV-5368: an uneven stretch's range (its Shared stretch line reads "about 3–5 min"), so combined_frequency gives the same.
    const uneven = g.shared?.unevenLow != null ? { low: g.shared.unevenLow, high: g.shared.headway } : null;
    return shared ? [{ stopIds: new Set(stopIdsEveryBranchServes(features)), every: shared.value, ...(uneven ? { unevenRange: uneven } : {}) }] : [];
  });
}

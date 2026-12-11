/**
 * The MCP's Live tools (CIV-1860): route_reliability and route_bunching, from Atlas Live's recordings through
 * shared/liveReliability.ts. Each answer states what Live has recorded for the agency (shared/liveCoverage.ts).
 */
import { PERIOD_LABELS, periodWithHours } from '../../shared/config';
import { DAY_TYPES, dayInSentence, dayPlural } from '../../shared/rules/days';
import { ALL_DAY_LABEL } from './allDayLabel';
import * as data from './atlasData';
import { liveReader } from './liveData';
import { LIVE_ARCHIVE_SLUGS } from '../../shared/liveAccess';
import { coverageLimits, routeIsRecorded } from '../../shared/liveCoverage';
import { RELIABILITY_BANDS, reliabilityDefinitionText, type RouteReliability } from '../../shared/liveReliability';
import { runTimeStretchLabel } from '../../shared/liveDashboard';
import { leftOutReason } from '../../shared/liveWording';
import { liveStopName } from '../../src/utils/stopLabel';
import { type Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { PAGE_NAMES } from '../../shared/pageNames';
import { cutoffsFrom, figuresAtCutoffs, type CutoffCounts, type Cutoffs } from '../../shared/liveCutoffs';

// #2329 (CIV-4552): headways.ts reads every recorded day, so route_bunching names every day type, in the shared day words.
const BUNCHING_DAYS = `Every day of each recorded week: ${DAY_TYPES.map(dayPlural).join(', ')} together. Atlas has no ${dayInSentence('Weekday')}-only bunching figure.`;
const LIVE_SOURCE = `${PAGE_NAMES.liveProduct}'s recordings of where vehicles were, matched to the timetable: past service, not how the route is running right now.`;
/** The meaning of every Live figure, worded from the shared rules (shared/rules/live.ts), at the agency's own on-time window (CIV-2222). */
const liveDefinitions = (slug: string) => ({
  ...reliabilityDefinitionText(slug),
  shares: 'Shares are fractions: 0.093 means 9.3% of departures. Give them as percentages, never as "1 in N" or "4 in 10".',
});
const bandLabel = (k: string) => (k === 'all' ? ALL_DAY_LABEL : periodWithHours(k as keyof typeof PERIOD_LABELS));
export function liveBand(p: unknown): string | null {
  if (p == null || p === '' || /^all/i.test(String(p))) return null;
  // The one period parser (CIV-4001), limited to the parts of the day Live measures.
  const key = data.parsePeriod(p);
  const k = RELIABILITY_BANDS.find(b => b !== 'all' && b === key);
  if (!k) throw new Error(`Part of the day must be one of: ${ALL_DAY_LABEL}, ${RELIABILITY_BANDS.filter(b => b !== 'all').map(b => PERIOD_LABELS[b as keyof typeof PERIOD_LABELS]).join(', ')}.`);
  return k;
}
const liveWeeks = (m: { thisWeek: { from: string; to: string } | null; lastWeek: { from: string; to: string } | null }) => ({ thisWeek: m.thisWeek, lastWeek: m.lastWeek });
/** Any public agency, whether or not its route files are on hand: Live figures don't need them. */
export async function liveAgencyFor(q: unknown) {
  const a = await data.findAgency(String(q ?? ''), await data.publicAgencies());
  if (!a) throw await data.noAgencyMatching(q, await data.publicAgencies());
  return a;
}
async function liveAgency(a: { slug: string; name: string }) {
  const [manifest, coverage] = await Promise.all([liveReader().manifest(a.slug), liveReader().coverage(a.slug)]);
  // Each answer states what Live has recorded for the agency (CIV-1860, Ryan: "mention the limits right now if applicable").
  const limits = coverage ? coverageLimits(coverage, manifest?.routes.length ?? 0) : undefined;
  if (!manifest) {
    const note = !LIVE_ARCHIVE_SLUGS.includes(a.slug)
      ? MCP_ANSWER_NOTES.liveNotRecorded(a)
      : MCP_ANSWER_NOTES.liveNoFiguresYet(a);
    return { none: { agency: a.name, live: null, note, ...(limits ? { limits } : {}) } };
  }
  return { manifest, limits };
}
async function liveRoute(a: { slug: string; name: string }, m: { routes: string[] }, route: unknown, limits?: string[]) {
  const q = String(route ?? '').trim().toLowerCase();
  const id = m.routes.find(r => r.toLowerCase() === q) ?? m.routes.find(r => q.startsWith(`${r.toLowerCase()} `));
  if (!id) {
    // CIV-4555: a route Live records but has no figures for is held back by the quality check, or has none yet; only a
    // route it doesn't record at all is "not one of them" (the limits line lists what it records).
    const held = (await liveReader().ranking(a.slug))?.held.find(h => h.route.toLowerCase() === q);
    if (held) return { none: { agency: a.name, route: held.route, live: null, held: true, ...(held.reason ? { note: held.reason } : {}), ...(limits ? { limits } : {}) } };
    if (q && routeIsRecorded(a.slug, [String(route).trim()])) return { none: { agency: a.name, live: null, note: MCP_ANSWER_NOTES.noLiveRoute(String(route).trim()), ...(limits ? { limits } : {}) } };
    return { none: { agency: a.name, live: null, routesWithFigures: m.routes, note: MCP_ANSWER_NOTES.liveRoutesOnly(a, route), ...(limits ? { limits } : {}) } };
  }
  const file = await liveReader().route(a.slug, id);
  if (!file) return { none: { agency: a.name, live: null, note: MCP_ANSWER_NOTES.noLiveRoute(id) } };
  return { file };
}

/**
 * Planners' own cut-offs (CIV-1869, Ryan: defaults stay, rankings use the defaults, a custom cut-off is labelled beside
 * its figure). The standard figures stay as they are; each week gains `atYourCutoffs`, worked out from the counts the
 * route file keeps, which are then left out of the answer.
 */
const STANDARD_RANKING = 'Rankings and ranked stops always use the standard cut-offs in definitions.';
type WeekWithCounts = { cutoffCounts?: CutoffCounts } | null;
function withoutCounts<T extends WeekWithCounts>(w: T): T {
  if (!w) return w;
  const { cutoffCounts: _drop, ...rest } = w;
  return rest as T;
}
function weekAtCutoffs<T extends WeekWithCounts & { leftOutDates?: string[] }>(w: T, cut: Cutoffs, custom: Array<keyof Cutoffs>) {
  if (!w) return w;
  // #1557 (CIV-5083): the days left out, worded as the Live page's hover gives them.
  const { leftOutDates, ...rest } = withoutCounts(w) as NonNullable<T>;
  const leftOut = leftOutDates?.length ? leftOutReason(leftOutDates) : null;
  return { ...rest, ...(leftOut ? { leftOut } : {}), ...(custom.length ? { atYourCutoffs: figuresAtCutoffs(w.cutoffCounts, cut, custom) } : {}) };
}

/** #1557 (CIV-5083): per direction, the stretch trip time is timed over, in the Live page's words, and whether it is the whole route. */
function tripTimeOver(rel: RouteReliability): Record<string, { stretch: string; wholeRoute: boolean }> | null {
  const s = rel.tripTimeStretches;
  if (!s) return null;
  return Object.fromEntries(Object.entries(s).map(([d, x]) => [rel.directions[d] ?? d, { stretch: runTimeStretchLabel(x, liveStopName)!, wholeRoute: x.fullRoute }]));
}

/** The Live tools (CIV-1860). The hosted pilot hides them until Ryan decides whether testers see Live figures. */
export const LIVE_TOOLS: readonly string[] = ['route_reliability', 'route_bunching', 'route_now', 'network_now', 'stop_now', 'route_speed', 'network_slow_spots'];

export const liveHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  route_reliability: async ({ agency: q, route, period: p, late_after_min, early_before_min }) => {
    const band = liveBand(p);
    const { cutoffs, custom } = cutoffsFrom({ late_after_min, early_before_min });
    const a = await liveAgencyFor(q);
    const live = await liveAgency(a);
    if ('none' in live) return live.none;
    if (route == null || String(route).trim() === '') {
      const r = await liveReader().ranking(a.slug);
      if (!r) return { agency: a.name, ranking: null, note: MCP_ANSWER_NOTES.noLiveRanking };
      const routes = [...r.routes].sort((x, y) => (y.lateShare ?? -1) - (x.lateShare ?? -1)).map(x => ({ route: x.route, name: x.titleLabel, lateShare: x.lateShare, lateShareLastWeek: x.lateLastWeek, departures: x.lateN, bunchedOrGappedShare: x.bunchingShare, deliveredShare: x.deliveredShare }));
      // #2319 (CIV-4542): the routes late more often than last week, listed, so a claim like "the only one" is read, not worked out.
      const lateMore = routes.filter(x => x.lateShare != null && x.lateShareLastWeek != null && x.lateShare > x.lateShareLastWeek).map(x => x.route);
      return { agency: a.name, ...liveWeeks(live.manifest), measured: 'Whole day, this week, most often late first.', ...(custom.length ? { cutoffs: `${STANDARD_RANKING} Ask about one route for figures at your own cut-off.` } : {}), routes, lateMoreThanLastWeek: lateMore, lateMoreThanLastWeekNote: MCP_ANSWER_NOTES.lateMoreThanLastWeek, held: r.held.map(h => ({ route: h.route, ...(h.reason ? { reason: h.reason } : {}) })), ...(live.limits ? { limits: live.limits } : {}), definitions: liveDefinitions(a.slug), source: LIVE_SOURCE };
    }
    const f = await liveRoute(a, live.manifest, route, live.limits);
    if ('none' in f) return f.none;
    const bands = Object.fromEntries(Object.entries(f.file.reliability.bands).filter(([k]) => !band || k === band)
      .map(([k, v]) => [bandLabel(k), v && { ...v, thisWeek: weekAtCutoffs(v.thisWeek, cutoffs, custom), lastWeek: weekAtCutoffs(v.lastWeek, cutoffs, custom) }]));
    // #2320 (CIV-4540): every part of the day's late stops in one list, so a claim about all of them is read, not assembled.
    const everyPart = new Map<string, { stopId: string; name: string; direction: string; mostDelayMin: number; partsOfDay: string[] }>();
    for (const [part, v] of Object.entries(bands)) for (const s of v?.lateStops ?? []) {
      const k = `${s.stopId}::${s.direction}`;
      const e = everyPart.get(k) ?? everyPart.set(k, { stopId: s.stopId, name: s.name, direction: s.direction, mostDelayMin: s.typicalDelayMin, partsOfDay: [] }).get(k)!;
      e.mostDelayMin = Math.max(e.mostDelayMin, s.typicalDelayMin);
      e.partsOfDay.push(part);
    }
    const lateStopsEveryPart = [...everyPart.values()].sort((x, y) => y.mostDelayMin - x.mostDelayMin);
    const over = tripTimeOver(f.file.reliability);
    return { agency: a.name, route: f.file.routeTitle, ...liveWeeks(live.manifest), directions: f.file.reliability.directions, weeksComparable: f.file.reliability.weeksComparable, weekDaysNote: MCP_ANSWER_NOTES.liveWeekDays, ...(over ? { tripTimeOver: over, tripTimeNote: MCP_ANSWER_NOTES.tripTimeOver } : {}), byPartOfDay: bands, ...(lateStopsEveryPart.length ? { lateStopsEveryPart, lateStopsNote: MCP_ANSWER_NOTES.lateStopsEveryPart } : {}), ...(live.limits ? { limits: live.limits } : {}), definitions: liveDefinitions(a.slug), ...(custom.length ? { cutoffs: `atYourCutoffs gives each figure at the cut-off asked for, worded beside it: share, and count of outOf (count meets the cut-off; outOf is every departure or gap counted); give it with that wording. ${STANDARD_RANKING}` } : {}), source: LIVE_SOURCE };
  },
  route_bunching: async ({ agency: q, route, period: p, bunched_within_min, gapped_factor }) => {
    const band = liveBand(p);
    const { cutoffs, custom } = cutoffsFrom({ bunched_within_min, gapped_factor });
    const a = await liveAgencyFor(q);
    const live = await liveAgency(a);
    if ('none' in live) return live.none;
    const f = await liveRoute(a, live.manifest, route, live.limits);
    if ('none' in f) return f.none;
    const bands = Object.fromEntries(Object.entries(f.file.bunching.bands).filter(([k]) => !band || k === band).map(([k, v]) => {
      if (!v) return [bandLabel(k), v];
      const { cutoffCounts, ...rest } = v;
      return [bandLabel(k), { ...rest, ...(custom.length ? { atYourCutoffs: { thisWeek: figuresAtCutoffs(cutoffCounts?.thisWeek, cutoffs, custom), lastWeek: figuresAtCutoffs(cutoffCounts?.lastWeek, cutoffs, custom) } } : {}) }];
    }));
    return { agency: a.name, route: f.file.routeTitle, ...liveWeeks(live.manifest), days: BUNCHING_DAYS, byPartOfDay: bands, ...(live.limits ? { limits: live.limits } : {}), definitions: liveDefinitions(a.slug), ...(custom.length ? { cutoffs: `atYourCutoffs gives bunched and gapped at the cut-offs asked for, each worded beside it: share, and count of outOf (count is the gaps bunched or gapped; outOf is every gap counted); give them with that wording. At your own cut-offs there is no combined bunched-or-gapped share, since one gap could count as both. ${STANDARD_RANKING}` } : {}), source: LIVE_SOURCE, note: MCP_ANSWER_NOTES.bunchingStart };
  },
};

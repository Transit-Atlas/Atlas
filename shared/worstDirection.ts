import { PERIOD_KEYS, type HeadwayByPeriod, type HeadwayByPeriodSustained, type PeriodKey } from './config.js';
import { DAYTIME_PERIOD_KEYS } from './rules/periods.js';
import { NO_PERIOD_SERVICE_TILE_VALUE } from './pmtilesProps.js';
import { MIN_SCHEDULE_DEPARTURES } from './rules/frequency.js';
import { ownDeparturesInPeriod } from './ownDepartures.js';
import { mainStretchCoverage } from './measuringStop.js';

/** #899: the longest midday wait at which a direction still runs at midday (the longest all-day threshold). */
export const ALL_DAY_MIDDAY_MAX_WAIT = 120;
/** A direction has a real midday reading only when its midday wait is under this (3 hours; MBTA 354). */
export const MIDDAY_READING_MAX_WAIT = 3 * 60;

export type WorstDirectionFeature = {
  properties: {
    routeShortName?: string | null;
    routeBranch?: string | null;
    day?: unknown;
    directionId?: number | null;
    tier?: string | null;
    headway?: number | null;
    headwayByPeriod?: HeadwayByPeriod;
    headwayByPeriodSustained?: HeadwayByPeriodSustained;
    worstDirectionHeadway?: number;
    worstDirectionHeadwayByPeriod?: HeadwayByPeriod;
    periodCoverageHeadway?: HeadwayByPeriod;
    worstDirectionPeriodCoverageHeadway?: HeadwayByPeriod;
    worstDirectionMiddayCap?: number;
    /** #899: the route direction's midday wait from every trip it runs (process-core). */
    directionMiddayWait?: number | null;
    [key: string]: unknown;
  };
};

function routeDayKey(routeShortName: string, routeBranch: string | null | undefined, day: unknown): string {
  return `${routeShortName}::${routeBranch ?? ''}::${day ?? ''}`;
}

/**
 * Route identity for worst-direction grouping. Many rail/ferry lines (MBTA Red Line, Metro-North,
 * LA Metro rail, PATH) publish no short name; they still need a worst-direction value, or the
 * filter falls back to each direction's own headway and one fast direction passes the route.
 */
function routeGroupName(props: WorstDirectionFeature['properties']): string | undefined {
  if (props.routeShortName) return props.routeShortName;
  const routeId = props.routeId;
  return routeId != null && routeId !== '' ? `id:${String(routeId)}` : undefined;
}

function maxNum(a: number | undefined, b: number): number {
  return a == null ? b : Math.max(a, b);
}

type PeriodCandidate = {
  hw: number;
  /** This pattern's full-window wait for the period (null/undefined when it has none). */
  coverage: number | null | undefined;
  tier: string | null | undefined;
  sustained: boolean;
};

/** Real destination tiers — not limited/span-only decoration. */
function isInfrequentTier(tier: string | null | undefined): boolean {
  return tier === 'infrequent';
}

/**
 * The one rule for which patterns speak for a direction in a period (FREQUENCY_RULES rules 2-3).
 * Rule 5 (CIV-82): a route may show the stretches that themselves pass; it never makes the
 * whole route pass. Pooled shared-stretch values never feed these stamps.
 * Candidates are the direction's non-span patterns that run in the period. Patterns that are not
 * steady there drop out, and occasional `infrequent` siblings drop out when the direction also has
 * a steady regular pattern. Both the period headway and the period coverage use this same pool, so
 * a rare variant (TTC 506's 7-trip High Park pattern) can no longer set the route's coverage while
 * the main pattern sets its headway. Returns an empty pool when no pattern is steady in the period;
 * callers must then keep the direction in the check (rule 3), never drop it.
 */
export function selectDirectionPeriodPool<T extends { tier: string | null | undefined; sustained: boolean }>(
  candidates: readonly T[],
): T[] {
  return preferRegular(candidates.filter(c => c.sustained));
}

/**
 * The coverage pool: the period pool when it has patterns, otherwise every pattern that runs in
 * the period (regular ones first). Patterns that do not run in the period at all never speak for
 * the direction while one that does exists, so a direction with no steady pattern is still judged
 * by the service it actually runs (not a 3-trip variant like NYCT B17's E 80 St), and never vanishes.
 */
export function selectDirectionCoveragePool<T extends { tier: string | null | undefined; sustained: boolean }>(
  candidates: readonly T[],
): T[] {
  const pool = selectDirectionPeriodPool(candidates);
  return pool.length > 0 ? pool : preferRegular(candidates);
}

function preferRegular<T extends { tier: string | null | undefined }>(candidates: readonly T[]): T[] {
  const regular = candidates.filter(c => !isInfrequentTier(c.tier));
  return regular.length > 0 ? regular : [...candidates];
}

type AllDayCandidate = { hw: number; tier: string | null | undefined; steady: boolean; periodsRun: number };

/** True when the pattern has a steady (sustained) headway in at least one period. */
function isSteadyInAnyPeriod(props: WorstDirectionFeature['properties']): boolean {
  const byPeriod = props.headwayByPeriod;
  if (!byPeriod) return false;
  return PERIOD_KEYS.some(pk => byPeriod[pk] != null && props.headwayByPeriodSustained?.[pk] !== false);
}

/** Daytime periods: a route that stops before late night is still an all-day route. */
const DAYTIME_PERIODS: readonly PeriodKey[] = DAYTIME_PERIOD_KEYS;

/** How many daytime periods the pattern runs in at all (any departure, so a full-window wait exists). */
function periodsRunIn(props: WorstDirectionFeature['properties']): number {
  const coverage = props.periodCoverageHeadway;
  return coverage ? DAYTIME_PERIODS.filter(pk => coverage[pk] != null).length : 0;
}

/**
 * The all-day pool for one direction (FREQUENCY_RULES rule 6). Occasional `infrequent` siblings
 * drop out as before. Then a pattern steady in no period drops out only when it also runs in
 * fewer daytime periods (AM peak to evening) than the steady patterns kept with it: that is an
 * occasional variant (TTC 102's 3-trip Markham short turn runs in 2, Warden in all 4). A slow
 * destination that runs all day is steady nowhere too, since every 90 minutes or slower leaves
 * under three departures in a peak window, but it runs in every daytime period, so it keeps the
 * bar (Dayton 17's West Loop, every 114). The pool only shrinks, so a headline can only come
 * down. A direction whose patterns are all unsteady keeps every pattern (rule 3).
 */
export function selectDirectionAllDayPool<T extends { tier: string | null | undefined; steady: boolean; periodsRun: number }>(
  candidates: readonly T[],
): T[] {
  const pool = preferRegular(candidates);
  const steady = pool.filter(c => c.steady);
  if (steady.length === 0) return pool;
  const keptPeriods = Math.max(...steady.map(c => c.periodsRun));
  return pool.filter(c => c.steady || c.periodsRun >= keptPeriods);
}

/** CIV-5642: coverage groups: every sibling (span included) per route and day, for the coverage pass. */
function coverageGroupsOf(features: WorstDirectionFeature[]): Map<string, WorstDirectionFeature[]> {
  // Coverage groups hold every sibling (span included) for the fallback below and the
  // mixed-artifact guard. Never invent an absent direction.
  const coverageGroups = new Map<string, WorstDirectionFeature[]>();
  for (const f of features) {
    const name = f.properties ? routeGroupName(f.properties) : undefined;
    if (!name || f.properties.directionId == null) continue;
    const key = routeDayKey(name, f.properties.routeBranch, f.properties.day);
    const group = coverageGroups.get(key) ?? [];
    group.push(f);
    coverageGroups.set(key, group);
  }
  return coverageGroups;
}

/** CIV-5642: each route and day's all-day and per-period candidates, by direction (span rows left out). */
function directionCandidates(features: WorstDirectionFeature[]): {
  dirAllDay: Map<string, Map<number, AllDayCandidate[]>>;
  dirPeriodCandidates: Map<string, Map<number, Map<PeriodKey, PeriodCandidate[]>>>;
} {
  // route+day → directionId → candidate all-day headways with tier
  const dirAllDay = new Map<string, Map<number, AllDayCandidate[]>>();
  // route+day → directionId → period → candidate period headways with tier
  const dirPeriodCandidates = new Map<string, Map<number, Map<PeriodKey, PeriodCandidate[]>>>();

  for (const f of features) {
    if (!f.properties) continue;
    if (f.properties.tier === 'span') continue;
    const sn = routeGroupName(f.properties);
    if (!sn) continue;
    const dirId = f.properties.directionId;
    if (dirId == null) continue;

    const key = routeDayKey(sn, f.properties.routeBranch, f.properties.day);

    const hw = f.properties.headway;
    if (hw != null) {
      let dirs = dirAllDay.get(key);
      if (!dirs) {
        dirs = new Map();
        dirAllDay.set(key, dirs);
      }
      let list = dirs.get(dirId);
      if (!list) {
        list = [];
        dirs.set(dirId, list);
      }
      list.push({
        hw,
        tier: f.properties.tier,
        steady: isSteadyInAnyPeriod(f.properties),
        periodsRun: periodsRunIn(f.properties),
      });
    }

    const byPeriod = f.properties.headwayByPeriod;
    if (byPeriod) {
      const sustained = f.properties.headwayByPeriodSustained;
      let dirMap = dirPeriodCandidates.get(key);
      if (!dirMap) {
        dirMap = new Map();
        dirPeriodCandidates.set(key, dirMap);
      }
      let periods = dirMap.get(dirId);
      if (!periods) {
        periods = new Map();
        dirMap.set(dirId, periods);
      }
      for (const [pk, v] of Object.entries(byPeriod) as [PeriodKey, number | null | undefined][]) {
        // #897: a sparse overnight window withholds its value but keeps its unsteady flag. Its
        // coverage still speaks for the direction (an unsteady candidate never sets the headway).
        const withheld = v == null && sustained?.[pk] === false;
        if (v == null && !withheld) continue;
        const list = periods.get(pk) ?? [];
        // Not real cadence for this window (edge bunch / barely-running short-turn) is kept as a
        // candidate only so it still counts as the direction's main service below.
        list.push({
          hw: v ?? Infinity,
          coverage: f.properties.periodCoverageHeadway?.[pk],
          tier: f.properties.tier,
          sustained: sustained?.[pk] !== false,
        });
        periods.set(pk, list);
      }
    }
  }
  return { dirAllDay, dirPeriodCandidates };
}

/** CIV-5642: the all-day pass. */
function allDayWorst(dirAllDay: Map<string, Map<number, AllDayCandidate[]>>): Map<string, number> {
  // All-day: per direction, max among regular-tier candidates when mixed with infrequent. An
  // occasional pattern, steady in no period and running in fewer daytime periods than the steady ones,
  // does not set the all-day value (#749: TTC 102's 3-trip Markham short turn read 657, TriMet
  // 12's two 1-trip patterns read 1141). See selectDirectionAllDayPool.
  const routeWorstHw = new Map<string, number>();
  for (const [key, dirs] of dirAllDay) {
    let routeWorst: number | undefined;
    for (const candidates of dirs.values()) {
      if (candidates.length === 0) continue;
      const pool = selectDirectionAllDayPool(candidates);
      const dirWorst = Math.max(...pool.map(c => c.hw));
      routeWorst = maxNum(routeWorst, dirWorst);
    }
    if (routeWorst != null) routeWorstHw.set(key, routeWorst);
  }
  return routeWorstHw;
}

/** CIV-5642: the per-period pass. */
function periodWorst(dirPeriodCandidates: Map<string, Map<number, Map<PeriodKey, PeriodCandidate[]>>>): Map<string, HeadwayByPeriod> {
  // Period: same rule as all-day, per direction. When the direction has a regular-tier pattern
  // running in the period, occasional `infrequent` siblings (TransLink 99's three AM Boundary
  // Loop extension trips, every 23) do not count against it. Then the worst sustained value per
  // direction, then the worst direction. Unsustained values never set the bar; the coverage
  // stamp below still fails a direction that leaves most of the window without service.
  const routeWorstHwByPeriod = new Map<string, HeadwayByPeriod>();
  for (const [key, dirMap] of dirPeriodCandidates) {
    const worst: HeadwayByPeriod = {};
    for (const periods of dirMap.values()) {
      for (const [pk, candidates] of periods) {
        // Pick the pool after the sustained check, so a direction that runs in the period always
        // contributes a value: dropping a sibling must never make a whole direction vanish.
        const pool = selectDirectionPeriodPool(candidates);
        for (const c of pool) {
          const cur = worst[pk];
          worst[pk] = cur == null ? c.hw : Math.max(cur, c.hw);
        }
      }
    }
    if (Object.keys(worst).length > 0) routeWorstHwByPeriod.set(key, worst);
  }
  return routeWorstHwByPeriod;
}

/** CIV-5642: the #899 midday cap for one route and day (see the coverage pass), set in middayCaps when it applies. */
function stampMiddayCap(key: string, group: WorstDirectionFeature[], directions: Set<number>, middayCaps: Map<string, number>): void {
  const dirList = [...directions];
  // The pipeline's direction-level midday wait (its best-served stop over every trip; process-core).
  // Older artifacts without it get no cap.
  const complete = group.every(f => f.properties.directionMiddayWait !== undefined);
  const wait = (direction: number): number | null => {
    const waits = group.filter(f => f.properties.directionId === direction)
      .map(f => f.properties.directionMiddayWait).filter((v): v is number => v != null);
    return waits.length ? Math.min(...waits) : null;
  };
  const waits = dirList.map(wait);
  // A direction with a midday headway reading on a drawn line and a wait under three hours is
  // judged by the sustained and coverage rules as before (GO 94 to Pickering: 09:35, 11:40,
  // then hourly, a 125 wait). A reading from two trips at the edge of the window does not
  // count: MBTA 354's AM run leaves at 09:10 and 09:40, then nothing until 16:00 (wait 320).
  const hasReading = dirList.map((direction, i) => waits[i] != null && waits[i]! < MIDDAY_READING_MAX_WAIT && group.some(f =>
    f.properties.directionId === direction && f.properties.headwayByPeriod?.midday != null));
  const runs = waits.map((v, i) => hasReading[i] || (v != null && v <= ALL_DAY_MIDDAY_MAX_WAIT));
  if (complete && runs.some(Boolean) && !runs.every(Boolean)) {
    middayCaps.set(key, NO_PERIOD_SERVICE_TILE_VALUE);
  } else if (complete && runs.every(Boolean)) {
    const caps = dirList
      .map((_, i) => hasReading[i] ? null : waits[i])
      .filter((v): v is number => v != null);
    if (caps.length > 0) middayCaps.set(key, Math.max(...caps));
  }
}

/** CIV-5642: the coverage pass, with the midday caps it sets. */
function coverageWorst(
  coverageGroups: Map<string, WorstDirectionFeature[]>,
  dirPeriodCandidates: Map<string, Map<number, Map<PeriodKey, PeriodCandidate[]>>>,
): { coverageStamps: Map<string, HeadwayByPeriod>; middayCaps: Map<string, number> } {
  // Coverage: per direction, the worst full-window wait among the same pool the period headway
  // uses. A direction with no steady pattern in the period keeps every sibling's coverage, so a
  // direction that leaves most of the window without service still fails the route.
  const coverageStamps = new Map<string, HeadwayByPeriod>();
  const middayCaps = new Map<string, number>();
  for (const [key, group] of coverageGroups) {
    if (!group.some(f => f.properties.periodCoverageHeadway !== undefined)) continue;
    const stamp: HeadwayByPeriod = {};
    const directions = new Set(group.map(f => f.properties.directionId as number));
    const dirMap = dirPeriodCandidates.get(key);
    for (const period of PERIOD_KEYS) {
      const values = [...directions].map(direction => {
        const siblings = group.filter(f => f.properties.directionId === direction);
        // Mixed old/new artifacts cannot establish a complete bound.
        if (siblings.some(f => f.properties.periodCoverageHeadway === undefined)) return null;
        // CIV-4408 (#2230, the CIV-4247 rule Ryan OK'd 2026-12-07: "A branch counts in a period only if it runs steadily
        // through it. Stray trips and bursts never set the value."): where the direction's main stretch runs steadily in
        // the period, its longest gap is the direction's coverage, so a branch with a hole in the window never sets it
        // (SEPTA T5 weekday Overnight: Elmwood-Island's 139-minute hole read 139 beside a main stretch every 32).
        const mainGap = mainStretchCoverage(siblings[0]?.properties as Parameters<typeof mainStretchCoverage>[0], period);
        if (mainGap != null) return mainGap;
        const pool = selectDirectionCoveragePool(dirMap?.get(direction)?.get(period) ?? []);
        const poolWaits = pool.map(c => c.coverage).filter((v): v is number => v != null);
        // The pool's members that report a coverage value speak for it. A member without one (a
        // steady row that borrows its period value from its branch, TTC 123's Long Branch via
        // East Mall) must not open the stamp to every sibling: that let a 2-trip West Mall row's
        // 336 set the route's midday wait. Only a pool where no member reports one falls back,
        // and then to the non-span siblings, as span rows do not speak for a direction while
        // another pattern does. A direction of span rows alone keeps theirs, so it never vanishes.
        if (poolWaits.length > 0) return Math.max(...poolWaits);
        const waitsOf = (rows: typeof siblings) => rows.map(f => f.properties.periodCoverageHeadway?.[period])
          .filter((v): v is number => v != null);
        const nonSpanWaits = waitsOf(siblings.filter(f => f.properties.tier !== 'span'));
        const waits = nonSpanWaits.length > 0 ? nonSpanWaits : waitsOf(siblings);
        return waits.length ? Math.max(...waits) : null;
      });
      stamp[period] = values.some(v => v == null) ? null : Math.max(...values as number[]);
      // #899: a route passes an all-day "every N" only when every direction meets it. The all-day
      // worst-direction value skips one-off patterns and reads a rush-hour direction by its peak
      // headline, so a direction with little or no midday service did not count. Its midday wait
      // caps the route instead:
      // - a direction with no midday service (a wait over two hours, the longest all-day
      //   threshold: an AM run ending at 09:10, a stray 12:00 short turn) beside one that has it
      //   fails the route at every all-day threshold;
      // - a direction with no midday headway reading but some midday service (a wait of two hours
      //   or less) caps it at that wait (rush-hour-heavy, every 100 at midday: fails every 30,
      //   passes every 120).
      // A direction with a midday headway is already read at its midday cadence. The cap is
      // its own value, not the all-day one, which also colours the line: colour, cards and "All
      // frequencies" are unchanged. Mixed old/new artifacts give no cap.
      if (period === 'midday' && directions.size > 1) stampMiddayCap(key, group, directions, middayCaps);
    }
    coverageStamps.set(key, stamp);
  }
  return { coverageStamps, middayCaps };
}

/**
 * Stamp worst-direction headway on every feature for client-side filter gating (AI-182).
 *
 * Whole-route filter semantics:
 * 1. Period: among destinations that are **real in that period** (not marked unsustained),
 *    take the **worst** (largest) headway per direction, then the worst of the two directions.
 *    Peak-only / ghost period patterns (TTC 63 St Clair midday) are unsustained and drop out.
 *    Two real destinations with different cadence (TTC 507 Long Branch 8 vs Marine Parade 25)
 *    keep the outer bar — dense trunk service is the frequency cut-back / stop path, not this score.
 * 2. All-day and period alike: drop pure `infrequent` siblings when the direction also has a
 *    regular tier pattern (short-turn / extension debris shouldn't set the filter).
 * 3. Period coverage (the full-window wait) uses the same per-direction pool as the period
 *    headway (`selectDirectionPeriodPool`). When no pattern in a direction is steady in the
 *    period, the patterns that run there decide (`selectDirectionCoveragePool`); when none runs,
 *    every sibling's coverage does. A late-start or sparse direction still fails (#507) and never
 *    vanishes from the check (#601).
 */
export function stampWorstDirectionHeadways(features: WorstDirectionFeature[]): void {
  const coverageGroups = coverageGroupsOf(features);
  const { dirAllDay, dirPeriodCandidates } = directionCandidates(features);
  const routeWorstHw = allDayWorst(dirAllDay);
  const routeWorstHwByPeriod = periodWorst(dirPeriodCandidates);
  const { coverageStamps, middayCaps } = coverageWorst(coverageGroups, dirPeriodCandidates);

  for (const f of features) {
    if (!f.properties) continue;
    const sn = routeGroupName(f.properties);
    if (!sn) continue;
    const key = routeDayKey(sn, f.properties.routeBranch, f.properties.day);
    const middayCap = middayCaps.get(key);
    if (middayCap != null) f.properties.worstDirectionMiddayCap = middayCap;
    else delete f.properties.worstDirectionMiddayCap;
    const coverage = coverageStamps.get(key);
    if (coverage) f.properties.worstDirectionPeriodCoverageHeadway = coverage;
    else delete f.properties.worstDirectionPeriodCoverageHeadway;
    const worst = routeWorstHw.get(key);
    if (worst != null) f.properties.worstDirectionHeadway = worst;
    else delete f.properties.worstDirectionHeadway;
    const worstByPeriod = routeWorstHwByPeriod.get(key);
    if (worstByPeriod) f.properties.worstDirectionHeadwayByPeriod = worstByPeriod;
    else delete f.properties.worstDirectionHeadwayByPeriod;
  }
}

/**
 * CIV-3892: on a route with no stretch values (no routeFilterHeadwayByPeriod, so the map's filter reads the worst-direction
 * stamps), a direction whose rows that run in a period all have fewer of their own trips there than a schedule needs (#720:
 * MIN_SCHEDULE_DEPARTURES) has no regular cadence in it, as the route card reads it ("Irregular", rowTooFewInPeriod). The
 * route then has no worst-direction value and no coverage there, so the map keeps it at no tier (Wichita 13 Saturday AM
 * peak: two trips an hour apart, kept at 60 beside the card's "Irregular"). Runs after stampWorstDirectionHeadways where the
 * stretch values are already on the features (normalizeRouteFilterFeatures: the tile build and the app), never in
 * process-core before the stretches are stamped, where every route would look stretch-less.
 */
export function clearTooFewNoStretchPeriods(features: WorstDirectionFeature[]): void {
  const groups = new Map<string, WorstDirectionFeature[]>();
  for (const f of features) {
    const name = f.properties ? routeGroupName(f.properties) : undefined;
    if (!name || f.properties.directionId == null) continue;
    const key = routeDayKey(name, f.properties.routeBranch, f.properties.day);
    const group = groups.get(key) ?? [];
    group.push(f);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.some(f => f.properties.routeFilterHeadwayByPeriod != null)) continue;
    const directions = new Set(group.map(f => f.properties.directionId as number));
    const cleared = PERIOD_KEYS.filter(period => [...directions].some(direction => {
      const counts = group
        // CIV-4820: a partial-weekday row (service on fewer than 3 weekdays) keeps no timetable, so it never took part in this
        // count; its one trip, now counted in its trips by hour, must not read as a direction too thin to have a cadence and
        // empty the sibling direction's figure (Bangor O, Broome 3, Yakima 9).
        .filter(f => f.properties.directionId === direction && f.properties.departuresByHour != null && f.properties.partialWeekdayServiceByPeriod == null)
        .map(f => ownDeparturesInPeriod(f.properties.departuresByHour as Record<string, number>, period))
        .filter(n => n > 0);
      return counts.length > 0 && counts.every(n => n < MIN_SCHEDULE_DEPARTURES);
    }));
    if (cleared.length === 0) continue;
    // The stamps are shared objects across the group; give the group fresh copies before clearing.
    const worst: HeadwayByPeriod = { ...(group[0].properties.worstDirectionHeadwayByPeriod ?? {}) };
    const coverage: HeadwayByPeriod = { ...(group[0].properties.worstDirectionPeriodCoverageHeadway ?? {}) };
    for (const period of cleared) { worst[period] = null; coverage[period] = null; }
    for (const f of group) {
      f.properties.worstDirectionHeadwayByPeriod = worst;
      f.properties.worstDirectionPeriodCoverageHeadway = coverage;
    }
  }
}

/**
 * CIV-6520 (Strategy, 2026-12-25): a destination two paths reach, whose buses don't take turns, is read on its row's own path (tripSetShadow's
 * mergedTailOf). In a part of the day where that would make the card look more frequent, the row keeps the line of the stop both paths share:
 *   1. a shorter wait than the shared stop's line: one end of it is shorter and the other isn't longer (HRT 26, weekday midday: every 33 became every 30;
 *      never Brampton 14, every 14 to every 13–25, which shows more of the wait); or
 *   2. a slowdown the shared stop's line names is gone, and the first wait is in the same tier, give or take 5% (Pace 381, Sunday evening: "every 20
 *      min until 8:22 PM, then every 30 min" became "every 21 min until 10:12 PM").
 * Not where the shared stop's line starts before the row's own first bus (Pace 381 to Moraine Valley, Sunday: from 6:41 AM, its first bus is 7:08).
 * A row the shared stop gives no wait stays "Irregular" where its new wait is shorter than any on its own path (LYNX 08, Saturday morning).
 * A row left with no number keeps the shared stop's line, since a "to" row counts every bus to its place, on either path (Strategy, 2026-12-25), where:
 *   - buses reach its last stop evenly and that line's wait isn't shorter than all of theirs (CamTran 7 to Tanneryville, weekday midday: every 60, and
 *     every 120 on each path; never LA Metro 236 to Sylmar, weekday morning: "every 31" where they are 62 to 65 apart). A stop on one path, before the
 *     paths meet, has fewer buses than the line says: a known limit, as at MiWay 90. A range's top end longer than they leave goes (withoutOnePathTop); or
 *   - it is a count of 1 to 3 trips (SEAT 7 to Hamilton Ave, weekday morning: "3 trips from 6–9 AM"), unless more buses reach the last stop than it
 *     holds (splitPathsHaveMore, which the card applies to both readings).
 *
 * It compares the finished words, read by the card's own code, because that is where these lines go wrong: with no steady wait on its own path the
 * card falls back to the row's older figures at its last stop, which count both paths together, and the stored lines don't show it.
 */
import { TIME_PERIODS, type PeriodKey } from '../shared/config.js';
import type { ShapeProperties, TimePeriod } from '../shared/cardTypes.js';
import { tierOfHeadway } from '../shared/colors.js';
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import { buildCurrentRoute } from '../shared/routeCardRoute.js';
import { buildDirectionGroups, routeDirectionOverrides } from '../shared/routeCardDirectionGroups.js';
import { buildRouteCardModel } from '../shared/routeCardRows.js';
import { buildRouteFacts } from '../shared/routeFacts.js';
import { cardGroupLines } from '../shared/routeCardRowHelpers.js';
import { dirIdNum } from '../shared/routeCardTrunk.js';
import { variantBase } from '../shared/routeVariants.js';
import { isHourInPeriod } from '../shared/rules/periods.js';
import { GRACE_MINUTES, MIN_CARD_ROW_DEPARTURES } from '../shared/rules/frequency.js';
import type { CardRowDisplay, CardSharedRow } from '../shared/routeCardRowTypes.js';
import type { DirectionOverrideConfig } from './directionReadingStamp.js';

type Props = Record<string, unknown>;
type Feature = { type?: string; properties?: Props | null; geometry?: unknown };
type Tail = Record<string, unknown>;
type Pieces = { pieces: Array<{ kind: string; index: number; periods: Partial<Record<PeriodKey, unknown>>; ownPath?: Partial<Record<PeriodKey, unknown>> }> };

/** What the row would hold read at the stop both paths share. On the feature only between the two passes; never published. */
export interface SharedStopReading { tail: Tail; rowPeriods: PeriodKey[]; piece?: Partial<Record<PeriodKey, unknown>> }
export const SHARED_STOP_READING = 'splitPathShared';

const PERIODS = TIME_PERIODS.map(p => p.key).filter(k => k !== 'overnight') as PeriodKey[];
const MAPS = ['maxGap', 'edge', 'pooled', 'cadence', 'longestGap', 'gapSpread', 'topGaps'];
const LISTS = ['consistent', 'notThrough'];

/** `own` with these parts of the day taken from `shared`: every field kept per part of the day, as a map or a list of its keys. */
function withPeriodsFrom(own: Tail, shared: Tail, periods: readonly PeriodKey[], withHours: boolean, inRows = false): Tail {
  const out: Tail = { ...own };
  for (const field of MAPS) {
    if (out[field] == null && shared[field] == null) continue;
    const merged = { ...(out[field] as object | undefined) } as Partial<Record<PeriodKey, unknown>>;
    const other = (shared[field] ?? {}) as Partial<Record<PeriodKey, unknown>>;
    for (const k of periods) { if (other[k] === undefined) delete merged[k]; else merged[k] = other[k]; }
    // The card reads a row's own maps without checking for them, so one left empty stays.
    if (Object.keys(merged).length > 0 || inRows) out[field] = merged; else delete out[field];
  }
  for (const field of LISTS) {
    if (out[field] == null && shared[field] == null) continue;
    out[field] = listFrom((out[field] ?? []) as PeriodKey[], (shared[field] ?? []) as PeriodKey[], periods);
  }
  if (withHours && !inRows) {
    const inThese = (h: string) => periods.some(k => isHourInPeriod(Number(h), k)), hours = (t: Tail) => Object.entries((t.departuresByHour ?? {}) as Record<string, number>);
    out.departuresByHour = Object.fromEntries([...hours(own).filter(([h]) => !inThese(h)), ...hours(shared).filter(([h]) => inThese(h))]);
  }
  if (out.rows != null && shared.rows != null) out.rows = withPeriodsFrom(out.rows as Tail, shared.rows as Tail, periods, withHours, true);
  return out;
}

const listFrom = (own: readonly PeriodKey[], shared: readonly PeriodKey[], periods: readonly PeriodKey[]): PeriodKey[] =>
  TIME_PERIODS.map(p => p.key).filter(k => (periods.includes(k) ? shared : own).includes(k));

/**
 * How much of the shared stop's reading a row takes: `whole` is the row as main reads it, stop and all, to compare with. A row that keeps it for only some
 * parts of the day keeps its own stop, so there it takes the `figures`, and the trips by hour too (`hours`) where the figures alone don't give those words
 * (HRT 26 to Lynnhaven Mall, weekday morning: "every 30 min from 7:04 AM", when its first bus arrives at the last stop).
 */
type Take = 'whole' | 'figures' | 'hours';

/** The row's properties with these parts of the day read at the shared stop. */
function atSharedStop(p: Props, periods: readonly PeriodKey[], take: Take): Props {
  const shared = p[SHARED_STOP_READING] as SharedStopReading | undefined;
  if (!shared || periods.length === 0) return p;
  const index = p.stretchIndex as number, meta = p.stretchMeta as { tails: Tail[] };
  const out: Props = { ...p, stretchMeta: { ...meta, tails: meta.tails.map((t, i) => (i !== index ? t : take === 'whole' ? shared.tail : withPeriodsFrom(t, shared.tail, periods, take === 'hours'))) } };
  const rows = listFrom((p.stretchRowPeriods ?? []) as PeriodKey[], shared.rowPeriods, periods);
  if (rows.length > 0) out.stretchRowPeriods = rows; else delete out.stretchRowPeriods;
  return out;
}

/**
 * The direction's pieces with this branch's parts of the day read at the shared stop. Every row of the direction holds a copy. The branch's own reading stays
 * beside it (`ownPath`) for the stop card, whose stops are on this path alone (NCTD 304 to Palomar College at 20066, weekday 3 to 7 PM: "Irregular", not "every 33").
 */
function piecesAtSharedStop(p: Props, index: number, piece: SharedStopReading['piece'], periods: readonly PeriodKey[]): Props {
  const held = p.pieceReadings as Pieces | undefined;
  if (!held || !piece || periods.length === 0) return p;
  return { ...p, pieceReadings: { ...held, pieces: held.pieces.map(x => {
    if (x.kind !== 'branch' || x.index !== index) return x;
    const now = { ...x.periods }, ownPath = { ...x.ownPath };
    for (const k of periods) { if (ownPath[k] === undefined) ownPath[k] = x.periods[k] ?? null; if (piece[k] === undefined) delete now[k]; else now[k] = piece[k]; }
    return { ...x, periods: now, ownPath };
  }) } };
}

/**
 * The waits a card line names. `low` and `top` are its first wait (both ends of a range), `high` the longest it names anywhere: the range, a later pace
 * or a single gap. `slows` is whether it names a slower pace later.
 */
export function lineWaits(text: string): { low: number; top: number; high: number; slows: boolean; from: number | null } | null {
  const words = text.replace(/[\u2060]/g, ''), first = words.match(/\bevery (\d+)(?:\s*[–-]\s*(\d+))?/);
  if (!first) return null;
  const low = Number(first[1]), top = Number(first[2] ?? first[1]), then = words.match(/then every (\d+)/), from = words.match(/\bfrom (\d{1,2})(?::(\d{2}))? ([AP])M/);
  const gaps = [...(words.match(/\bgaps? .*$/)?.[0] ?? '').matchAll(/\d+/g), ...words.matchAll(/(\d+) min gap/g)].map(m => Number(m[1] ?? m[0]));
  return {
    low, top, high: Math.max(top, Number(then?.[1] ?? 0), ...gaps), slows: then != null && Number(then[1]) > top,
    from: from ? (Number(from[1]) % 12) * 60 + Number(from[2] ?? 0) + (from[3] === 'P' ? 720 : 0) : null,
  };
}

/** Tier edges give or take 5%, as the card's own rule reads them. */
const TIER_ALLOWANCE = 1.05;
const sameTier = (a: number, b: number) => tierOfHeadway(a) === tierOfHeadway(b) || tierOfHeadway(Math.max(a, b) / TIER_ALLOWANCE) === tierOfHeadway(Math.min(a, b));

/**
 * Whether the line keeps the shared stop's words. `firstBus` is the row's own first bus in the part of the day, and `shortest` the shortest wait on
 * its own path there; either is undefined where the data doesn't say.
 */
export function keepsSharedWords(own: string, shared: string, firstBus?: number, shortest?: number): boolean {
  const now = lineWaits(own), was = lineWaits(shared);
  if (!now) return false;
  if (!was) return shortest != null && now.top < shortest;
  if (was.from != null && firstBus != null && was.from < firstBus) return false;
  if ((now.low < was.low && now.high <= was.high) || (now.high < was.high && now.low <= was.low)) return true;
  return was.slows && !now.slows && sameTier(now.low, was.low);
}

type Line = { label: string; value: string; trips?: number; display: CardRowDisplay; feature: ShapeProperties };
type Card = Map<number, { lines: Line[]; shared: CardSharedRow | null; sharedText?: string }>;
/** A part of the day that kept the shared stop's words: the row's, or only its direction's Shared stretch line. */
export interface KeptPeriod { route: string; day: string; direction: number; period: PeriodKey; line: 'row' | 'stretch' }

/** Whether a row with no number on its own path takes the shared stop's count: 1 to 3 trips, the counts a card gives in place of a wait (CIV-6775). */
export const keepsSharedCount = (own: Pick<Line, 'value' | 'trips'>, shared: Pick<Line, 'trips'>): boolean =>
  own.trips == null && lineWaits(own.value) == null && shared.trips != null && shared.trips < MIN_CARD_ROW_DEPARTURES;

/** The waits at a stop count as even within 5 minutes of each other, or a quarter of the shortest (Strategy, 2026-12-25). */
const EVEN_WAIT_RATIO = 1.25;
type Waits = { low: number; high: number; buses: number };
/** The longest wait that still counts as even with `wait`. */
const evenTop = (wait: number): number => Math.max(wait + GRACE_MINUTES, wait * EVEN_WAIT_RATIO);

/** Whether a row with no number on its own path takes the shared stop's wait: `atLastStop` is the waits between all its buses there, on either path. */
export function keepsSharedWait(own: Pick<Line, 'value' | 'trips'>, shared: Pick<Line, 'value'>, atLastStop: Waits | undefined): boolean {
  const was = lineWaits(shared.value);
  if (own.trips != null || lineWaits(own.value) != null || !was || !atLastStop || atLastStop.buses < 2) return false;
  const { low, high } = atLastStop;
  if (was.low < low) return false;
  // Uneven waits, all covered by a line that names its slowdown, are told truly by it (Citilink 4WL, weekday afternoon: "every 30 min until 4:52 PM, then every 60 min").
  return high <= evenTop(low) || (was.slows && was.low === low && was.high >= high);
}

/**
 * The shared stop's line with no top end longer than the buses at the last stop leave (Strategy, 2026-12-25): that end is the wait on one path alone, so
 * the line keeps its other end (Mata 36 to Centennial Dr, Sunday midday: "every 61–120 min" is "every 61 min", where buses come every 57 or 63).
 */
export function withoutOnePathTop(line: CardRowDisplay, atLastStop: Waits | undefined): CardRowDisplay {
  const { headway, trunkHeadway: low } = line.value;
  if (!atLastStop || line.value.headwayLabel != null || headway == null || low == null || low >= headway || headway <= evenTop(atLastStop.high)) return line;
  return { ...line, value: { ...line.value, displayH: low, headway: low, shownHeadway: low } };
}

/** Applies the rule to an agency's rows, in place, and takes the shared stop's readings off them. */
export function keepSharedStopWords(features: Feature[], slug: string, config: DirectionOverrideConfig = {}): KeptPeriod[] {
  const split = features.filter(f => f.properties?.[SHARED_STOP_READING] != null);
  // A branch's `period` and `noRegular` are already in the sections file (extractAgencySections), never on the public row, so a copied reading brings
  // none back: with them, LYNX 08's Shared stretch, Saturday morning, read "every 30 min" for ten buses 15 to 17 apart but once.
  for (const f of split) { const { tail } = f.properties![SHARED_STOP_READING] as SharedStopReading; delete tail.period; delete tail.noRegular; }
  const agencies = [{ slug, directionLabels: config.directionLabels, directionHeadsigns: config.directionHeadsigns }];
  const cards = new Map<string, { day: string; rows: Feature[] }>();
  for (const f of split) {
    const p = f.properties!, id = JSON.stringify([p.routeId, p.day]);
    (cards.get(id) ?? cards.set(id, { day: String(p.day), rows: [] }).get(id)!).rows.push(f);
  }
  const kept: Array<KeptPeriod & { feature: Feature; take?: Take; rowLine?: CardRowDisplay; stretchLine?: CardSharedRow }> = [];
  for (const { day, rows } of cards.values()) {
    const first = rows[0].properties!;
    // The card can fold in the route's sister routes (a lettered family), never another number's.
    const family = variantBase(String(first.routeShortName ?? `id:${first.routeId}`));
    const onCard = features.filter(({ properties: p }) => p?.routeId && (p.day === undefined || p.day === day) && variantBase(String(p.routeShortName ?? `id:${p.routeId}`)) === family);
    const key = buildRouteFacts({ ...first, agencySlug: slug } as unknown as ShapeProperties).key;
    const read = (period: PeriodKey, shared: readonly Feature[], take: Take): Card => {
      const copies = onCard.map(f => ({ ...f, properties: sharedStopRow(f, shared, [period], take) })) as unknown as GeoJSON.Feature[];
      normalizeRouteFilterFeatures(copies as never);
      const route = buildCurrentRoute(key, { [slug]: { type: 'FeatureCollection', features: copies } }, day as never, period as TimePeriod);
      const out: Card = new Map();
      if (!route) return out;
      const { directionLabels, directionHeadsigns } = routeDirectionOverrides(agencies, slug, route.routeShortName);
      const card = buildRouteCardModel({
        routeShortName: route.routeShortName, routeLongName: route.routeLongName, directions: route.directions,
        directionGroups: buildDirectionGroups(route, period as TimePeriod, directionLabels, directionHeadsigns), agencyFeatures: copies, period: period as TimePeriod,
        maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
      });
      card.groups.forEach((group, i) => {
        const lines = cardGroupLines(group, i, card.limitedWord, false), before = group.shared ? 1 : 0, dir = dirIdNum(group.dirId), had = out.get(dir);
        out.set(dir, {
          lines: [...(had?.lines ?? []), ...group.rows.map((r, n) => ({ label: lines[n + before].label, value: String(lines[n + before].value), trips: r.display(null).value.tripCount, display: r.display(null), feature: r.feature }))],
          shared: had?.shared ?? group.shared, sharedText: had?.sharedText ?? (group.shared ? String(lines[0].value) : undefined),
        });
      });
      return out;
    };
    for (const period of PERIODS) {
      const own = read(period, [], 'whole'), all = read(period, rows, 'whole');
      for (const f of rows) {
        const p = f.properties!, direction = dirIdNum(p.directionId as number), now = own.get(direction), was = all.get(direction);
        if (!now || !was) continue;
        const tail = (p.stretchMeta as { tails: OwnTail[] }).tails[p.stretchIndex as number];
        const isRow = (l: { feature: ShapeProperties }) => l.feature.headsign === p.headsign && l.feature.stretchRole === 'tail' && l.feature.stretchIndex === p.stretchIndex;
        const row = now.lines.find(isRow), sharedRow = was.lines.find(isRow);
        const at = { route: String(p.routeId), day, direction, period, feature: f };
        const shownWith = (take: Take) => read(period, [f], take).get(direction)?.lines.find(isRow)?.value;
        // The line itself, not its figures: read at the row's own stop, they give other words (CamTran 7: "Irregular", or "every 64–120 min").
        const atLastStop = (p.periodGapSpread as Partial<Record<PeriodKey, Waits>> | undefined)?.[period];
        if (row && sharedRow && (keepsSharedCount(row, sharedRow) || keepsSharedWait(row, sharedRow, atLastStop))) {
          kept.push({ ...at, line: 'row', rowLine: withoutOnePathTop(sharedRow.display, atLastStop) });
        }
        if (row && sharedRow && keepsSharedWords(row.value, sharedRow.value, firstBusIn(tail, period), tail.rows?.gapSpread?.[period]?.low)) {
          const take = shownWith('figures') === sharedRow.value ? 'figures' : 'hours';
          // Where the figures come from somewhere else and the words wouldn't change, the row's data stays its own (NJ Transit 167Q, weekday afternoon).
          if (take === 'figures' || shownWith('hours') !== row.value) kept.push({ ...at, line: 'row', take });
          continue;
        }
        // The Shared stretch line alone: its row keeps its own path, where the shared stop's words can overstate it (Pace 381, Saturday morning).
        if (now.sharedText && was.shared && !was.shared.irregular && keepsSharedWords(now.sharedText, was.sharedText!)) kept.push({ ...at, line: 'stretch', stretchLine: was.shared });
      }
    }
  }
  for (const { feature, period, take } of kept) {
    if (take) for (const f of features) if (sameDirection(f, feature)) f.properties = sharedStopRow(f, [feature], [period], take);
  }
  for (const { feature, period, rowLine } of kept) {
    // As the published file holds it: a field with no value isn't written.
    if (rowLine) feature.properties = { ...feature.properties, sharedStopRow: { ...(feature.properties!.sharedStopRow as object | undefined), [period]: JSON.parse(JSON.stringify(rowLine)) } };
  }
  for (const { feature, period, stretchLine } of kept) {
    if (!stretchLine) continue;
    const { headway, edgeText, edgeEvery, estimated, unevenTop, unevenLow } = stretchLine;
    const line = Object.fromEntries(Object.entries({ headway, edgeText, edgeEvery, estimated, unevenTop, unevenLow }).filter(([, v]) => v !== undefined));
    for (const f of features) if (sameDirection(f, feature)) f.properties = { ...f.properties, sharedStopLine: { ...(f.properties!.sharedStopLine as object | undefined), [period]: line } };
  }
  for (const f of split) delete f.properties![SHARED_STOP_READING];
  return kept.map(({ route, day, direction, period, line }) => ({ route, day, direction, period, line }));
}

type OwnTail = { span?: { first?: number }; edge?: Partial<Record<PeriodKey, { from?: number }>>; rows?: { gapSpread?: Partial<Record<PeriodKey, { low: number }>> } };

/** The row's own first bus where the part of the day starts late for it: its line's own "from", or the day's first bus. */
function firstBusIn(tail: OwnTail, period: PeriodKey): number | undefined {
  const start = TIME_PERIODS.find(t => t.key === period)!.startHour * 60, first = tail.span?.first;
  return tail.edge?.[period]?.from ?? (first != null && first >= start ? first : undefined);
}

const sameDirection = (a: Feature, b: Feature): boolean => a.properties?.routeId === b.properties?.routeId && a.properties?.day === b.properties?.day && a.properties?.directionId === b.properties?.directionId;

/** A row's properties with `shared`'s rows read at the shared stop in these parts of the day: its own reading where it is one, and its copy of their branch's piece. */
function sharedStopRow(f: Feature, shared: readonly Feature[], periods: readonly PeriodKey[], take: Take): Props {
  let p: Props = { ...f.properties };
  for (const s of shared) if (sameDirection(f, s)) p = piecesAtSharedStop(p, s.properties!.stretchIndex as number, (s.properties![SHARED_STOP_READING] as SharedStopReading).piece, periods);
  return shared.includes(f) ? atSharedStop(p, periods, take) : p;
}

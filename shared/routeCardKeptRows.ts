/**
 * CIV-3676 (Ryan, 2026-12-02, picked 1 after "Is there a better solution?"): reading the card at the map's stop must not make a
 * destination's row disappear. A row today's card shows (read at the row's last stop) that the map-stop reading would drop
 * stays where it was and reads its trips and their hours at the map's stop in the stop card's words ("2 trips from 7–9 PM";
 * Ryan, 2026-12-03, picked 1), or the card's no-number word where it has none there.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { CardRow, RouteCardModel } from './routeCardRows';
import { keptRowTrips, type TripWords } from './keptRowWords';
import { dirIdNum } from './routeCardTrunk';
import { withoutSplitPathCounts, withSharedStopRows } from './splitPaths';
import { shouldShowDirectionSections } from './routeCardDirectionLayout';

export { keptRowWords } from './keptRowWords';

type CardGroup = RouteCardModel['groups'][number];

const destinationKey = (dirId: number | string, d: ShapeProperties) => `${dirIdNum(dirId)}|${(d.headsign ?? '').trim().toLowerCase()}`;

/** A card row reading its trips and the hours they run in, in place of a figure. */
export function keptRow(row: CardRow, period: TimePeriod, noNumberWord: string, said: TripWords = keptRowTrips(row.feature, period, noNumberWord)): CardRow & { kept: true } {
  const { words, trips, span, hours } = said;
  return {
    ...row,
    id: `${row.id}|kept`,
    kept: true,
    display: hoveredHour => {
      const shown = row.display(hoveredHour);
      return {
        ...shown,
        value: { ...shown.value, isLimited: true, rowNoRegular: false, edgeText: undefined, estimated: undefined, headway: undefined, headwayLabel: undefined, shownHeadway: undefined, shownThen: undefined, trunkHeadway: undefined, colorHeadway: null, tripCount: trips, tripSpan: span, tripHours: hours },
        limitedLabel: words,
        pieceNumber: undefined,
      };
    },
  };
}

/** The card without its filled-in directions where the other reading of the card has rows of its own to put back (rows are put back by destination, so one with
 * none leaves the filled-in row: MiWay 107 weekday late). */
function withoutFilledInBeside(model: RouteCardModel, other: RouteCardModel): RouteCardModel {
  const read = (g: CardGroup) => other.groups.some(o => dirIdNum(o.dirId) === dirIdNum(g.dirId) && !o.filledIn && (o.rows.some(r => !!r.feature.headsign?.trim()) || o.shared != null || o.spanRows.length > 0));
  return model.groups.some(g => g.filledIn && read(g)) ? { ...model, groups: model.groups.filter(g => !(g.filledIn && read(g))) } : model;
}

/**
 * The map-stop card (`atMapStop`) with every destination row today's card (`atLastStop`) shows and the map-stop card drops put back
 * in its direction, after that direction's own rows. Night rows are left alone (the Night card reads its own grade).
 */
export function keepRowsThatWouldGo(atMapStop: RouteCardModel, atLastStop: RouteCardModel, period: TimePeriod, forMapLines = false): RouteCardModel {
  if (period === 'all') return atMapStop;
  // CIV-6218: a filled-in direction gives way to the other reading's own rows, so a row kept before reads as it did.
  const model = withoutFilledInBeside(atMapStop, atLastStop), today = withoutFilledInBeside(atLastStop, atMapStop);
  const shown = new Set(model.groups.flatMap(g => [
    // CIV-6940: a row that came off, or took another name, because none of its buses run then is never put back.
    ...(g.borrowed ?? []).map(d => destinationKey(g.dirId, d)),
    ...g.rows.map(r => destinationKey(g.dirId, r.feature)),
    ...g.spanRows.flatMap(s => (s.feature ? [destinationKey(g.dirId, s.feature)] : [])),
  ]));
  const keptByDir = new Map<number, CardRow[]>();
  const todayGroupByDir = new Map<number, CardGroup>();
  const rowsIn = (m: RouteCardModel, dirId: number) => m.groups.filter(x => dirIdNum(x.dirId) === dirId).reduce((n, x) => n + x.rows.length + x.spanRows.length, 0);
  for (const g of today.groups) {
    todayGroupByDir.set(dirIdNum(g.dirId), g);
    // A direction with as many rows as today only renamed one (another destination now speaks for it): nothing went.
    if (rowsIn(model, dirIdNum(g.dirId)) >= rowsIn(today, dirIdNum(g.dirId))) continue;
    for (const r of g.rows) {
      if (r.night || !r.feature.headsign) continue;
      const key = destinationKey(g.dirId, r.feature);
      if (shown.has(key)) continue;
      shown.add(key);
      const list = keptByDir.get(dirIdNum(g.dirId)) ?? [];
      const kept = withSharedStopRows([r.setOff ? r : keptRow(r, period, model.noRegularLabel)], period);
      // CIV-6520: the card's word only; which lines the map hides as irregular (cardIrregularLines) is as it was.
      list.push(...(forMapLines ? kept : withoutSplitPathCounts(kept, period, model.noRegularLabel)));
      keptByDir.set(dirIdNum(g.dirId), list);
    }
  }
  if (keptByDir.size === 0) return model;
  const groups: CardGroup[] = model.groups.map(g => {
    const kept = keptByDir.get(dirIdNum(g.dirId));
    if (!kept) return g;
    keptByDir.delete(dirIdNum(g.dirId));
    return { ...g, rows: [...g.rows, ...kept], hasVisibleRows: true };
  });
  // A direction the map-stop card has no section for keeps today's section with only its kept rows.
  for (const [dirId, kept] of keptByDir) {
    const g = todayGroupByDir.get(dirId)!;
    groups.push({ ...g, shared: null, onlySharedPasses: false, rows: kept, spanRows: [], hasVisibleRows: true });
  }
  // Directions in today's card's order (the order a rider knows), then any only the map-stop card has.
  const order = [...today.groups, ...model.groups].map(g => dirIdNum(g.dirId));
  groups.sort((a, b) => order.indexOf(dirIdNum(a.dirId)) - order.indexOf(dirIdNum(b.dirId)));
  const visible = groups.filter(g => g.rows.length > 0 || g.shared || g.spanRows.length > 0);
  const displayGroups = visible.map(g => g.source);
  return { ...model, groups: visible, displayGroups, doesNotRun: false, hasPeriodService: true, showDirectionSections: shouldShowDirectionSections(displayGroups) };
}

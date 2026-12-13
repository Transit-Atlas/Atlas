/**
 * CIV-3676 (Ryan, 2026-12-02, picked 1 after "Is there a better solution?"): reading the card at the map's stop must not make a
 * destination's row disappear. A row today's card shows (read at the row's last stop) that the map-stop reading would drop
 * stays where it was and reads its trips and their hours at the map's stop in the stop card's words ("2 trips from 7–9 PM";
 * Ryan, 2026-12-03, picked 1), or the card's no-number word where it has none there.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import type { CardRow, RouteCardModel } from './routeCardRows';
import { keptRowWords } from './keptRowWords';
import { dirIdNum } from './routeCardTrunk';
import { shouldShowDirectionSections } from './routeCardDirectionLayout';

export { keptRowWords } from './keptRowWords';

type CardGroup = RouteCardModel['groups'][number];

const destinationKey = (dirId: number | string, d: ShapeProperties) => `${dirIdNum(dirId)}|${(d.headsign ?? '').trim().toLowerCase()}`;

function keptRow(row: CardRow, period: TimePeriod, noNumberWord: string): CardRow & { kept: true } {
  const words = keptRowWords(row.feature, period, noNumberWord);
  return {
    ...row,
    id: `${row.id}|kept`,
    kept: true,
    display: hoveredHour => {
      const shown = row.display(hoveredHour);
      return {
        ...shown,
        value: { ...shown.value, isLimited: true, rowNoRegular: false, edgeText: undefined, headway: undefined, headwayLabel: undefined, shownHeadway: undefined, shownThen: undefined, trunkHeadway: undefined, colorHeadway: null },
        limitedLabel: words,
        pieceNumber: undefined,
      };
    },
  };
}

/**
 * The map-stop card (`model`) with every destination row today's card (`today`) shows and the map-stop card drops put back
 * in its direction, after that direction's own rows. Night rows are left alone (the Night card reads its own grade).
 */
export function keepRowsThatWouldGo(model: RouteCardModel, today: RouteCardModel, period: TimePeriod): RouteCardModel {
  if (period === 'all') return model;
  const shown = new Set(model.groups.flatMap(g => [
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
      list.push(keptRow(r, period, model.noRegularLabel));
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

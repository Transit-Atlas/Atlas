/** The two kinds of direction a route card gains when it would have none: one read from the direction's start or end, one from the buses that set off. */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { keptRowTrips } from './keptRowWords';
import type { RouteCardDirectionGroup } from './routeCardDirectionGroups';
import { emptyCardRows } from './routeCardEmptyCard';
import { keptRow } from './routeCardKeptRows';
import type { CardGroup, CardRow } from './routeCardRowTypes';
import { withSetOffValue, type SetOffRow } from './routeCardSetOffRows';

/** Builds a direction's rows from the lines given, with nothing filled in or mended. */
type BuildGroup = (group: RouteCardDirectionGroup) => CardGroup;

/** CIV-7057: a direction whose only rows are the buses that set off in the period. `on` is the direction as it was, where the card had one; `added` notes which directions got one. */
export function setOffCardGroup(source: RouteCardDirectionGroup, from: SetOffRow[], build: BuildGroup, period: TimePeriod, noNumberWord: string, on: CardGroup | undefined, added: Set<number>): CardGroup | null {
  if (from.length === 0) return null;
  const built = build({ ...source, realTier: from.map(x => x.shown), span: [] });
  const rows = built.rows.flatMap(row => {
    const x = from.find(one => one.shown === row.feature);
    return x ? [withSetOffValue(x.shown === x.feature ? row : { ...row, borrowedFeature: true }, x, period, noNumberWord)] : [];
  });
  if (rows.length === 0) return null;
  added.add(source.dirId);
  // The full line's destination has no bus then, so its row isn't put back (keepRowsThatWouldGo).
  return { ...(on ?? built), source: { ...source, wholeStretchBars: true }, shared: null, onlySharedPasses: false, rows, spanRows: [], hasVisibleRows: true, filledIn: true, borrowed: from.map(x => x.feature) };
}

/** CIV-6855: a direction read from its main stretch's start or end times, or its own trips; null where it has neither. */
export function edgeCardGroup(source: RouteCardDirectionGroup, inDirection: readonly ShapeProperties[], build: BuildGroup, period: TimePeriod, noNumberWord: string): CardGroup | null {
  const read = emptyCardRows(inDirection as ShapeProperties[], period);
  const built = build({ ...source, realTier: read.map(r => r.feature), span: [] });
  const rows = built.rows.flatMap((row): CardRow[] => {
    const from = read.find(r => r.feature === row.feature);
    if (!from) return [];
    const { places, ownTrips } = from;
    if (ownTrips !== undefined) return [keptRow(row, period, noNumberWord, keptRowTrips(row.feature, period, noNumberWord, ownTrips ?? undefined))];
    if (row.display(null).value.edgeText == null) return [];
    // The drawn row needs a number behind its words (RouteDirectionRow): the one the words give.
    const display: CardRow['display'] = (...at) => {
      const shown = row.display(...at);
      const { shownHeadway } = shown.value;
      return shown.value.headway != null || shown.value.isLimited || shownHeadway == null ? shown : { ...shown, value: { ...shown.value, displayH: shownHeadway, headway: shownHeadway } };
    };
    return [places.length === 1 ? { ...row, display, edgeAdded: true } : { ...row, display, edgeAdded: true, hover: { directionId: source.dirId, headsigns: [row.feature.headsign!, ...places] } }];
  });
  if (rows.length === 0) return null;
  // Several rows leave no bus out, so their bars stay their own (Centro 974: four school buses a minute apart, not "every 1 min").
  return { ...built, source: rows.length === 1 ? { ...source, wholeStretchBars: true } : source, shared: null, onlySharedPasses: false, spanRows: [], hasVisibleRows: true, filledIn: true, readsEdge: true,
    // Every place is on a row, so none is put back as a row of its own (keepRowsThatWouldGo).
    borrowed: read.flatMap(r => r.places.map(headsign => ({ ...r.feature, headsign }))), rows };
}

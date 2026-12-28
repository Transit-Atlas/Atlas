/**
 * CIV-7307, THE SIDE BEING CHECKED: one checkout's card lines from one agency's files, as words, for --timetable. Route
 * cards as card-timetable/lines.ts reads them; stop cards as stopCardDiffs.ts builds their rows.
 */
import { frequencyWithLowText } from '../../../shared/frequencyDisplay';
import type { PeriodKey } from '../../../shared/rules/periods';
import type { AgencyStopEdges } from '../../../shared/stopEdges';
import { cardLines } from '../card-timetable/lines';
import type { CardLine } from '../card-timetable/judge';
import { loadStopCardCode, ROUTE_LIST_ROW, SHARED_STRETCH_ROW, stopCardRows, type StopCardCode, type StopCardRow } from '../stopCardDiffs';

/** One stop card row (stopCardRows' "<route>|<day>|<period>|<destination>" key, at one stop) as a line to judge. */
export function stopLine(key: string, stop: string, row: StopCardRow, routeIds: readonly string[]): CardLine {
  const [route, day, period, head] = key.split('|');
  const shared = head.startsWith(SHARED_STRETCH_ROW);
  const headsign = shared || head === ROUTE_LIST_ROW ? null : head.replace(/ \(\d+\)$/, '');
  const named = headsign === '(no destination)' ? null : headsign;
  // A row with a number is read back in the card's words; its "from N" is the low end of a range.
  const low = /^from (\d+(?:\.\d+)?)$/.exec(row.words)?.[1];
  const words = shared || row.figure == null ? row.words : frequencyWithLowText(row.figure, low ? Number(low) : null);
  return {
    day, period: period as PeriodKey, route, routeId: routeIds[0] ?? route, sameNumber: routeIds.slice(1),
    directionId: shared ? Number(head.slice(SHARED_STRETCH_ROW.length).trim() || 0) : null,
    line: shared ? 'shared' : 'row', label: head, headsign: named, words, stop, ownStop: true, alone: !named, stopCard: true,
  };
}

/** `recompute` drops the release's stamped figure, so a code change is read by the code that changed, as card-compare does. */
export async function claimLines(slug: string, collection: GeoJSON.FeatureCollection, edges: AgencyStopEdges | null, recompute: boolean, code?: StopCardCode): Promise<{ lines: CardLine[]; routeIds: string[] }> {
  const stamped = () => {
    const copy = structuredClone(collection);
    for (const f of copy.features) {
      f.properties = { ...f.properties, agencySlug: slug };
      if (recompute) delete (f.properties as Record<string, unknown>).directionReading;
    }
    return copy.features;
  };
  const byNumber = new Map<string, Set<string>>();
  for (const f of collection.features) {
    const p = f.properties as { routeId?: string; routeShortName?: string | null } | null;
    if (p?.routeId == null) continue;
    const number = String(p.routeShortName || p.routeId);
    (byNumber.get(number) ?? byNumber.set(number, new Set()).get(number)!).add(String(p.routeId));
  }
  const lines = cardLines(stamped());
  // The stop rows are keyed by route number: two route ids under one number are built apart, or one's row hides the other's.
  const apart: Set<string>[] = [];
  for (const ids of byNumber.values()) [...ids].forEach((id, i) => (apart[i] ??= new Set()).add(id));
  const stopCode = code ?? await loadStopCardCode();
  for (const own of apart) {
    const features = stamped().filter(f => { const id = (f.properties as { routeId?: string } | null)?.routeId; return id == null || own.has(String(id)); });
    for (const [key, stops] of stopCardRows(stopCode, slug, features as never, edges)) {
      const id = [...byNumber.get(key.split('|')[0]) ?? []].find(x => own.has(x));
      for (const [stop, row] of stops) lines.push(stopLine(key, stop, row, id ? [id] : []));
    }
  }
  return { lines, routeIds: [...new Set([...byNumber.values()].flatMap(ids => [...ids]))] };
}

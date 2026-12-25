/**
 * CIV-7187, THE SIDE BEING CHECKED: the lines each route card shows, as words. The one file that uses the app's card code, and
 * only to learn what the card says and which stop it names: no count or time of the card's is taken as true. The judging
 * side (gtfs.ts, words.ts, judge.ts) never imports it.
 */
import type { ShapeProperties } from '../../../shared/cardTypes';
import { PERIOD_KEYS } from '../../../shared/rules/periods';
import { directionStretch, rowStretch } from '../../../shared/measuringStop';
import { buildDirectionGroups } from '../../../shared/routeCardDirectionGroups';
import { routeCardDirectionOrder } from '../../../shared/routeCardRoute';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { buildRouteCardModel, cardGroupLines } from '../../../shared/routeCardRows';
import { noNumberRowLabel, stopRunsOnlyText } from '../../../shared/noticeCopy';
import { routeCardNotices } from '../../../shared/routeCardNotices';
import type { CardLine } from './judge';

export function cardLines(features: GeoJSON.Feature[]): CardLine[] {
  normalizeRouteFilterFeatures(features as never);
  const byRoute = new Map<string, ShapeProperties[]>();
  for (const f of features) {
    const p = f.properties as ShapeProperties | null;
    if (!p || p.routeId == null || p.isCorridor || !p.day) continue;
    const key = `${p.day}|${p.routeId}`;
    (byRoute.get(key) ?? byRoute.set(key, []).get(key)!).push(p);
  }
  const out: CardLine[] = [];
  for (const feats of byRoute.values()) {
    const first = feats[0];
    for (const period of PERIOD_KEYS) {
      const directions = routeCardDirectionOrder(feats, period);
      const card = { routeShortName: first.routeShortName ?? null, routeLongName: first.routeLongName ?? null, directions };
      const model = buildRouteCardModel({ ...card, directionGroups: buildDirectionGroups(card, period), agencyFeatures: features, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
      const base = { day: String(first.day), period, routeId: String(first.routeId), route: String(first.routeShortName || '') };
      if (model.doesNotRun) {
        // No rows: the card says what it says in its period line, or its filter line.
        const notices = routeCardNotices({ directions, model, period, maxHeadway: Infinity, selectedRouteOutOfFilter: true, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false, forStopCard: false });
        const said = notices.period ?? notices.filter;
        // A card that says nothing still has its line, so it is counted: not checked, never left out.
        const words = !said ? ''
          : said.code === 'N9' && 'activeRange' in said && said.activeRange ? stopRunsOnlyText(said.activeRange, 'trips' in said ? said.trips as number | null : null)
          : said.code === 'N8' || said.code === 'N11' ? 'no trips' : said.text;
        out.push({ ...base, directionId: null, line: 'card', label: '', headsign: null, words, stop: null, ownStop: false, alone: true });
        continue;
      }
      model.groups.forEach((group, gi) => {
        const directionId = Number(group.dirId);
        const words = cardGroupLines(group, gi, noNumberRowLabel({ nightView: false }), false);
        const alone = !group.shared && group.rows.length === 1 && group.spanRows.length === 0;
        let i = 0;
        if (group.shared) {
          const feature = group.rows[0]?.feature;
          const stop = (feature && directionStretch(feature)?.refStop) || null;
          out.push({ ...base, directionId, line: 'shared', label: words[i].label, headsign: null, words: words[i].value, stop, ownStop: true, alone: true });
          i++;
        }
        for (const row of group.rows) {
          const feature = row.feature;
          const stretch = rowStretch(feature) as { refStop?: string } | null;
          const main = directionStretch(feature) as { refStop?: string } | null;
          const substitute = (feature.rowSubstituteEdge as Record<string, { stop?: string } | undefined> | undefined)?.[period]?.stop;
          const stop = substitute ?? stretch?.refStop ?? main?.refStop ?? feature.rowPeriodEdgeStop ?? null;
          out.push({ ...base, directionId, line: 'row', label: words[i].label, headsign: feature.headsign ?? null, words: words[i].value, stop, ownStop: substitute == null && stretch?.refStop != null, alone });
          i++;
        }
        for (; i < words.length; i++) out.push({ ...base, directionId, line: 'row', label: words[i].label, headsign: words[i].label, words: words[i].value, stop: null, ownStop: false, alone: false });
      });
    }
  }
  return out;
}

/**
 * CIV-3786: basic broken text on route cards, read from the card's own model over a release agency file. One finding per
 * card row (or direction) whose words are plainly wrong, whatever the cause:
 *
 * - `placeholder-name`: a destination that is a placeholder, not a place ("to Route", Orangeville Orange #2092), or text
 *   such as "undefined" or "NaN" leaking into a label;
 * - `raw-id`: a destination that is an ID, not a name (no letters at all, or an underscore code such as "stop_123");
 * - `route-as-place`: a destination that is the route's own number or name;
 * - `blank-figure`: a row with a name and nothing beside it (no figure, not limited, not "Irregular");
 * - `duplicate-row`: two rows in one direction with the same words.
 *
 * Read-only. Used by `scripts/audit/audit-card-text.ts` and the data-check report.
 */
import type { ShapeProperties, TimePeriod } from '../../src/hooks/useIntervalStats';
import { PERIOD_KEYS } from '../../shared/config';
import { isCodeDestination } from '../../shared/cleanHeadsign';
import { buildDirectionGroups } from '../../shared/routeCardDirectionGroups';
import { buildRouteCardModel } from '../../shared/routeCardRows';
import { routeCardDirectionOrder } from '../../shared/routeCardRoute';

export const CARD_TEXT_KINDS = ['placeholder-name', 'raw-id', 'route-as-place', 'blank-figure', 'duplicate-row'] as const;
export type CardTextKind = typeof CARD_TEXT_KINDS[number];

export interface CardTextFinding {
  kind: CardTextKind;
  agency: string;
  route: string;
  day: string;
  period: TimePeriod;
  direction: number;
  /** The row's words as the card shows them. */
  text: string;
}

const PLACEHOLDER = /^(route|line|trip|destination|unknown|none|n\/?a|tbd|-+|\.+|\?+)$/i;
const LEAKED = /\b(undefined|null|NaN)\b|\[object /;

/** The place names a row label carries: "304C · to Distillery" -> ["Distillery"]; "from A to B" -> ["A", "B"]. */
export function rowPlaceNames(label: string): string[] {
  const body = label.replace(/^[^·]*·\s*/, '').trim();
  const m = /^(?:from\s+(.*?)\s+)?to\s+(.*)$/i.exec(body);
  if (!m) return [];
  return [m[1], m[2]].filter((s): s is string => s != null).map(s => s.trim());
}

function nameKind(name: string, route: ShapeProperties): CardTextKind | null {
  if (name === '' || PLACEHOLDER.test(name) || LEAKED.test(name)) return 'placeholder-name';
  if (isCodeDestination(name)) return 'raw-id';
  const own = [route.routeShortName, route.routeLongName].filter(Boolean).map(s => String(s).toLowerCase());
  if (own.includes(name.toLowerCase()) || own.some(s => name.toLowerCase() === `route ${s}`)) return 'route-as-place';
  return null;
}

/** Every card-text finding for one agency's features (properties, already normalized by normalizeRouteFilterFeatures). */
export function cardTextFindings(agency: string, features: readonly ShapeProperties[], agencyFeatures: GeoJSON.Feature[] = []): CardTextFinding[] {
  const byRoute = new Map<string, ShapeProperties[]>();
  for (const p of features) {
    if (!p || p.routeId == null || p.isCorridor) continue;
    const k = `${p.day}|${p.routeId}`;
    (byRoute.get(k) ?? byRoute.set(k, []).get(k)!).push(p);
  }
  const out: CardTextFinding[] = [];
  for (const [k, feats] of [...byRoute].sort(([a], [b]) => a.localeCompare(b))) {
    const day = k.slice(0, k.indexOf('|'));
    const first = feats[0];
    const route = String(first.routeShortName || first.routeLongName || first.routeId);
    for (const period of PERIOD_KEYS) {
      const directions = routeCardDirectionOrder(feats, period);
      const card = { routeShortName: first.routeShortName ?? null, routeLongName: first.routeLongName ?? null, directions };
      const model = buildRouteCardModel({ ...card, directionGroups: buildDirectionGroups(card, period), agencyFeatures, period, maxHeadway: Infinity, nightView: false, stableColors: true, hideSpan: false });
      // A card whose route has no trips in the period lists its destinations with no figure under a "no trips" notice
      // (CIV-3439); a blank row is broken only where the card shows a figure somewhere else.
      const cardRuns = !model.doesNotRun && model.hasPeriodService !== false && model.groups.some(g => g.shared?.headway != null || g.rows.some(r => {
        const v = r.display(null).value;
        return !r.night && (v.headway != null || v.isLimited || v.rowNoRegular);
      }));
      for (const g of model.groups) {
        const at = { agency, route, day, period, direction: Number(g.dirId) };
        const seen = new Set<string>();
        for (const r of g.rows) {
          if (r.night) continue;
          const label = String(r.label ?? '');
          if (LEAKED.test(label)) out.push({ ...at, kind: 'placeholder-name', text: label });
          else for (const name of rowPlaceNames(label)) {
            const kind = nameKind(name, first);
            if (kind) { out.push({ ...at, kind, text: label }); break; }
          }
          const { value } = r.display(null);
          if (cardRuns && value.headway == null && !value.isLimited && !value.rowNoRegular) out.push({ ...at, kind: 'blank-figure', text: label });
          if (seen.has(label)) out.push({ ...at, kind: 'duplicate-row', text: label });
          seen.add(label);
        }
      }
    }
  }
  return out;
}

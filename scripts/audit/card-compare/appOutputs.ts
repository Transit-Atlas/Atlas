/**
 * CIV-6984: what the site shows from one agency's route file, worked out by THIS checkout's code. A refactor that changes a
 * signature used here updates this file in the same commit; the base side keeps running its own copy.
 */
import type { DayType, ShapeProperties, TimePeriod } from '../../../shared/cardTypes';
import { headwayToTierColor } from '../../../shared/colors';
import { isHourInPeriod, SPARKLINE_HOURS } from '../../../shared/config';
import { routeHourModel } from '../../../shared/hourChartModel';
import { directionReadings } from '../../../shared/routeCardRows';
import { routeReading } from '../../../shared/routeReading';
import { cardIrregularFeatures } from '../../../shared/frequencySegmentFilters';
import { computeFrequencySegmentOverlay } from '../../../shared/frequencySegments';
import { isHiddenByIrregularFilter } from '../../../shared/irregularRoutes';
import { buildDirectionGroups, routeDirectionOverrides } from '../../../shared/routeCardDirectionGroups';
import { shownRouteCard, withHoveredParts } from '../../../shared/routeCardHoverRows';
import { liveScheduledRows } from '../../../shared/liveScheduledHeadway';
import { routeCardNotices } from '../../../shared/routeCardNotices';
import { FEATURES } from '../../../shared/config';
import { cardGroupLines, reportRowValueText, sharedRowFigure } from '../../../shared/routeCardRowHelpers';
import type { CardRowDisplay, RouteCardModel } from '../../../shared/routeCardRowTypes';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { buildRouteFacts } from '../../../shared/routeFacts';
import { featurePassesHeadwayFilter, routeFilterColourHeadway } from '../../../shared/routeHeadwayFilter';
import { routeListDisplay, routeListLowEnd } from '../../../shared/routeListDisplay';
import { routeListBadgeLabel, routeListCellText } from '../../../shared/effectiveHeadway';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';
import { DAY_TYPES } from '../../../shared/rules/days';
import { PUBLIC_TIER_MAXES } from '../../../shared/rules/frequency';
import { PERIOD_KEYS } from '../../../shared/rules/periods';
import type { AgencyStopEdges } from '../../../shared/stopEdges';
import { overlayShapes } from '../overlayDiffs';
import { loadStopCardCode, stopCardRows } from '../stopCardDiffs';
import { stable, type Kind, type Line } from './diffOutputs';

type Agencies = Parameters<typeof routeDirectionOverrides>[0];
const PERIODS: TimePeriod[] = ['all', ...PERIOD_KEYS];

const attempt = (make: () => string): string => {
  try { return make(); } catch (e) { return `ERROR ${String((e as Error).message ?? e).slice(0, 200)}`; }
};

/** A row's words and layout, without its colour and dimming (compared as dot colours and the filter). */
function displayText(d: CardRowDisplay): string {
  const { colorHeadway: _colour, dimmed: _dimmed, ...value } = d.value;
  return stable({ ...d, value });
}
const rowDot = (d: CardRowDisplay) => headwayToTierColor(d.value.colorHeadway ?? d.value.headway);

export async function appOutputs(slug: string, collection: GeoJSON.FeatureCollection, edges: AgencyStopEdges | null, agencies: Agencies, kinds: ReadonlySet<Kind>): Promise<Line[]> {
  const out: Line[] = [];
  const add = (kind: Kind, key: string, make: () => string) => { if (kinds.has(kind)) out.push([kind, key, attempt(make)]); };

  // The site's rows carry their agency (useAgencyData), which the card's rules for one agency or route read.
  const stamped = () => { const copy = structuredClone(collection); for (const f of copy.features) f.properties = { ...f.properties, agencySlug: slug }; return copy; };

  // The stop card normalises its own copy, so it reads the file before this side's normalise touches it.
  if (kinds.has('stop cards')) {
    try {
      const rows = stopCardRows(await loadStopCardCode(), slug, stamped().features as never, edges);
      for (const [key, stops] of rows) for (const [stop, row] of stops) out.push(['stop cards', `${key}|stop ${stop}`, stable(row)]);
    } catch (e) { out.push(['stop cards', 'all', `ERROR ${String((e as Error).message).slice(0, 200)}`]); }
  }

  const fc = structuredClone(collection);
  normalizeRouteFilterFeatures(fc.features as never);
  for (const f of fc.features) f.properties = { ...f.properties, agencySlug: slug };
  // Without the release's stamped figure the card works it out itself, which is the code a refactor changes.
  for (const f of fc.features) delete (f.properties as Record<string, unknown> | null)?.directionReading;
  const layers = { [slug]: fc };
  const props = fc.features.map(f => f.properties as unknown as ShapeProperties).filter(p => p?.routeId && !(p as { stopId?: string }).stopId);

  // The same route over two days or files is one card key.
  const byKey = new Map<string, ShapeProperties[]>();
  for (const p of props) {
    const key = buildRouteFacts(p, slug).key;
    (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(p);
  }

  const needCard = (['card rows', 'shared line', 'hovered hours', 'dot colours', 'frequency filter'] as Kind[]).some(k => kinds.has(k));
  for (const [routeKey, routeProps] of byKey) {
    for (const day of DAY_TYPES) {
      const dayProps = routeProps.filter(p => p.day === undefined || p.day === day);
      if (!dayProps.length) continue;
      for (const period of PERIODS) {
        const at = `${routeKey}|${day}|${period}`;
        add('list text', at, () => {
          const list = routeListDisplay(dayProps, period);
          return stable({ list, reading: routeReading(dayProps, period).list, cell: routeListCellText(list), compact: routeListCellText(list, true), badge: routeListBadgeLabel(list), low: routeListLowEnd(dayProps, period) });
        });
        add('dot colours', `${at}|list`, () => { const list = routeListDisplay(dayProps, period); return headwayToTierColor(list.colorHeadway ?? list.headway); });
        if (!needCard) continue;
        try {
          const route = buildCurrentRoute(routeKey, layers, day as DayType, period);
          if (!route) { add('card rows', at, () => 'no card'); continue; }
          const overrides = routeDirectionOverrides(agencies, slug, route.routeShortName);
          const cardRoute = { ...route, directionHeadsigns: overrides.directionHeadsigns };
          const groups = buildDirectionGroups(route, period, overrides.directionLabels, overrides.directionHeadsigns);
          const input = {
            directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups: groups,
            agencyFeatures: fc.features, period, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false,
          };
          const card: RouteCardModel = withHoveredParts(cardRoute, input, shownRouteCard(cardRoute, input));
          const hours = SPARKLINE_HOURS.filter(h => period !== 'all' && isHourInPeriod(h, period));
          card.groups.forEach((g, gi) => {
            const dir = `${at}|dir ${g.dirId} #${gi}`;
            add('card rows', dir, () => stable({
              bound: g.boundLabel, spans: g.spanRows.map(s => s.label), filledIn: g.filledIn, limited: card.limitedWord,
              noRegular: card.noRegularService, doesNotRun: card.doesNotRun,
              rows: g.rows.map(r => ({ label: r.label, unnamed: r.unnamed, night: r.night, text: reportRowValueText(r), value: displayText(r.display(null)) })),
              lines: cardGroupLines({ ...g, shared: null }, gi, card.limitedWord),
            }));
            add('shared line', dir, () => {
              if (!g.shared) return 'none';
              const { hover: _hover, dimmed: _dimmed, ...shared } = g.shared;
              return stable({ shared, figure: sharedRowFigure(g.shared), line: cardGroupLines(g, gi, card.limitedWord).filter(l => l.shared) });
            });
            add('dot colours', dir, () => stable({ rows: g.rows.map(r => rowDot(r.display(null))), shared: g.shared ? headwayToTierColor(g.shared.headway) : null }));
            for (const hour of hours) {
              // Only the rows that read differently at this hour: the rest read as the card at rest.
              add('hovered hours', `${dir}|${hour}h`, () => stable(g.rows.flatMap(r => {
                const rest = displayText(r.display(null)), there = r.display(hour), text = displayText(there);
                return text === rest && rowDot(there) === rowDot(r.display(null)) ? [] : [{ row: r.id, label: r.label, text, dot: rowDot(there) }];
              })));
            }
          });
          add('card rows', `${at}|notices`, () => {
            const agency = (agencies as ReadonlyArray<{ slug: string }>).find(a => a.slug === slug);
            const n = routeCardNotices({
              directions: route.directions, model: card, nightView: false, agencyFeatures: fc.features, period, maxHeadway: Infinity,
              selectedRouteOutOfFilter: false, hideFilterNotices: false, unevenEnabled: FEATURES.unevenBanner, variantShortNames: null,
              agency: agency as never, routeOverrideNote: undefined, routeIsStale: false, expDateStr: '',
            } as never);
            return stable(n);
          });
          add('card rows', `${at}|live`, () => stable([null, 0, 1].map(dir => liveScheduledRows(fc, routeKey, day as DayType, period, dir, overrides).map(({ coordinates: _line, ...line }) => line))));
          // The Night mode's card ignores the period (CIV-934), so it is read once.
          if (period === 'all') add('card rows', `${at}|night`, () => {
            const night = shownRouteCard(cardRoute, { ...input, nightView: true });
            return stable(night.groups.map((g, gi) => ({ dir: g.dirId, lines: cardGroupLines(g, gi, night.limitedWord), night: g.rows.map(r => r.night) })));
          });
          add('hovered hours', `${at}|chart`, () => {
            const readings = directionReadings({
              directions: route.directions, agencyFeatures: fc.features, maxHeadway: Infinity, nightView: false,
              groupsFor: p => (p === period ? groups : buildDirectionGroups(route, p, overrides.directionLabels, overrides.directionHeadsigns)),
            });
            const model = routeHourModel({ groups: card.displayGroups, directions: route.directions, primaryMultiBranch: card.primaryMultiBranch, period, hours: SPARKLINE_HOURS, readingOf: g => readings.of(g, period) });
            return stable(model.defaultMerged);
          });
          {
            const max = PUBLIC_TIER_MAXES[1];
            add('frequency filter', `${at}|card at ${max}`, () => {
              const filtered = shownRouteCard(cardRoute, { ...input, maxHeadway: max });
              return stable(filtered.groups.map(g => ({ dir: g.dirId, onlyShared: g.onlySharedPasses, shared: g.shared?.dimmed ?? false, rows: g.rows.map(r => [r.label, r.display(null).value.dimmed]) })));
            });
          }
        } catch (e) { add('card rows', at, () => { throw e; }); }
      }
    }
  }

  const rowName = (p: ShapeProperties) => `${p.routeId} ${p.day ?? ''} dir ${p.directionId ?? ''} to ${p.headsign ?? ''} ${p.routeVariant ?? ''}`;
  for (const p of props) {
    add('hide occasional', `${rowName(p)}|any time`, () => String(isHiddenByIrregularFilter(p)));
    for (const period of PERIODS) {
      add('frequency filter', `${rowName(p)}|${period}`, () => stable(PUBLIC_TIER_MAXES.map(max => [max, featurePassesHeadwayFilter(p, period, max)])));
      add('dot colours', `${rowName(p)}|${period}|map line`, () => headwayToTierColor(routeFilterColourHeadway(p, period)));
    }
  }
  if (kinds.has('hide occasional')) {
    for (const period of PERIODS.filter(p => p !== 'all')) {
      add('hide occasional', `lines|${period}`, () => stable([...cardIrregularFeatures(layers, period).keys()].map(rowName).sort()));
    }
  }
  if (kinds.has('frequency filter')) {
    try {
      for (const [key, shape] of overlayShapes(computeFrequencySegmentOverlay, slug, fc)) out.push(['frequency filter', `overlay|${key}`, shape]);
    } catch (e) { add('frequency filter', 'overlay', () => { throw e; }); }
  }
  return out;
}

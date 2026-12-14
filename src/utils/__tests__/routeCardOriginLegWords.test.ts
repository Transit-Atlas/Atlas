import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDirectionGroups, routeDirectionOverrides } from '../../../shared/routeCardDirectionGroups';
import { buildRouteCardModel, cardGroupLines } from '../../../shared/routeCardRows';
import { buildCurrentRoute } from '../../../shared/routeCardRoute';
import { buildRouteFacts } from '../../../shared/routeFacts';
import { normalizeRouteFilterFeatures } from '../../../shared/routeFilterNormalize';

// CIV-3805 (#2106, Ryan on GO Lakeshore West eastbound: "This also looks a little weird"): a leg that starts partway along the
// line and ends where a row already there goes names only where it starts, so the destination isn't said twice and the figure
// fits beside it. GO LW from the public release (mx4b6sk2), LW features only.
function cardLines(file: string, slug: string, day: string, period: string) {
  const fc = JSON.parse(readFileSync(join(__dirname, 'fixtures', file), 'utf8')) as GeoJSON.FeatureCollection;
  normalizeRouteFilterFeatures(fc.features as Array<{ properties: Record<string, unknown> }>);
  let key = '';
  for (const f of fc.features) { const p = f.properties as Record<string, unknown>; p.agencySlug = slug; key = buildRouteFacts(p as never).key; }
  const route = buildCurrentRoute(key, { [slug]: fc }, day as never, period as never)!;
  const o = routeDirectionOverrides([], slug, route.routeShortName);
  const directionGroups = buildDirectionGroups(route, period as never, o.directionLabels, o.directionHeadsigns);
  const model = buildRouteCardModel({ directions: route.directions, routeShortName: route.routeShortName, routeLongName: route.routeLongName, directionGroups, agencyFeatures: fc.features, period: period as never, maxHeadway: Infinity, nightView: false, stableColors: false, hideSpan: false });
  return model.groups.map((g, gi) => cardGroupLines(g, gi, model.limitedWord).map(l => `${l.label}: ${l.value}`));
}

describe('a leg to a place a row already names says only where it starts (CIV-3805)', () => {
  it('GO LW eastbound, weekday midday: "from West Harbour GO", not "from West Harbour GO to Union Station GO"', () => {
    expect(cardLines('go-lw.json', 'go', 'Weekday', 'midday')[1]).toEqual([
      'to Union Station GO: every 30 min',
      'from West Harbour GO: every 60 min',
    ]);
  });

  // Guard: no direction names a destination twice, in any period, weekday or Saturday.
  it.each(['Weekday', 'Saturday'].flatMap(day => ['amPeak', 'midday', 'pmPeak', 'evening', 'late'].map(period => [day, period])))('GO LW %s %s: no row repeats a destination another row reads', (day, period) => {
    for (const lines of cardLines('go-lw.json', 'go', day, period)) {
      const labels = lines.map(l => l.split(': ')[0]);
      const plain = new Set(labels.filter(l => l.startsWith('to ')));
      for (const label of labels) {
        const m = /^from .+? (to .+)$/.exec(label);
        expect(m && plain.has(m[1]) ? label : null).toBeNull();
      }
    }
  });
});

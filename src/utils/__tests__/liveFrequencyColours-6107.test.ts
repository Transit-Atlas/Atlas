// CIV-6107: main Live's map lines take Studio's live-gap colours (liveGapColour through liveNetworkColours), grey
// with no reading and never the schedule's colour; Studio's Frequency view colours through the same function.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headwayToTierColor } from '../../../shared/colors';
import { slowerDirectionGap } from '../../../shared/liveGapsNow';
import { NOT_MEASURED_LINE_COLOUR, buildLiveGapColourExpression, buildLiveGapRankExpression } from '../../components/Interval/map/routeStyle';
import { liveFrequencySegments, liveGapColour, liveNetworkColours, networkFrequencySegments, withOpenRouteGaps } from '../liveFrequencyColours';
import type { MapSegment } from '../../apps/live/components/routeMapModel';

const gap = (median: number, longest = median) => ({ from: null, longest, median });
const seg = (extra: Partial<MapSegment>): MapSegment => ({ fromStopId: 'a', toStopId: 'b', coordinates: [[0, 0], [1, 1]], value: 1, step: 1, ...extra });

const ROOT = join(import.meta.dirname, '..', '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');

describe('one live-gap colour for both pages (CIV-6107)', () => {
  it('the colour is the tier colour of the median gap, and no reading is no colour', () => {
    expect(liveGapColour(gap(6), 'default')).toBe(headwayToTierColor(6, 'default'));
    expect(liveGapColour(null, 'default')).toBeUndefined();
    // Studio's stretches read it too.
    const [s] = liveFrequencySegments([seg({})], [{ shared: false, gap: gap(14), coordinates: null }], 'default');
    expect(s.color).toBe(liveGapColour(gap(14), 'default'));
    const [n] = networkFrequencySegments([seg({ route: '504', directionId: 0 })], { agency: 'ttc', now: 0, routes: { '504': [{ directionId: 0, gap: gap(6) }] } }, 'default');
    expect(n.color).toBe(liveGapColour(gap(6), 'default'));
  });

  it("CIV-6048: a stretch no card row covers takes the direction's whole-line gap, as main Live colours the open route", () => {
    const rows = [{ shared: false, gap: gap(5), coordinates: [[10, 10], [11, 11]] as [number, number][] }, { shared: false, gap: gap(7), coordinates: [[20, 20], [21, 21]] as [number, number][] }];
    expect(liveFrequencySegments([seg({})], rows, 'default')[0].color).toBeUndefined();
    expect(liveFrequencySegments([seg({})], rows, 'default', gap(11))[0].color).toBe(liveGapColour(gap(11), 'default'));
    expect(liveFrequencySegments([seg({})], undefined, 'default', gap(11))[0].color).toBe(liveGapColour(gap(11), 'default'));
    expect(read('src/apps/studio/Live.tsx')).toContain('liveFrequencySegments(kept.segments, shownRows, colorMode, directionGap)');
  });

  it("CIV-5990: Studio's open route with no reading draws in Live's not-measured grey at full strength, never faint", () => {
    // Faint is only for a stretch with neither a step nor a colour (PageMapLayer's seg-nm); the open route always carries a colour.
    const live = read('src/apps/studio/Live.tsx');
    expect(live).toMatch(/liveFrequencySegments\(kept\.segments, shownRows, colorMode, directionGap\)\.map\(seg => \(seg\.color \? seg : \{ \.\.\.seg, color: NOT_MEASURED_LINE_COLOUR \}\)\)/);
    expect(read('src/components/Interval/map/PageMapLayer.tsx')).toContain("nm: s.step == null && !s.color ? 1 : 0");
    // Main Live's picked route takes the same grey with no reading.
    expect(read('src/components/Interval/map/useRouteStyling.ts')).toContain('selected: buildLiveGapColourExpression(liveColours.routes, NOT_MEASURED_LINE_COLOUR)');
  });

  it("main Live's open route takes its card's readings, as Studio's does (Spokane 1: grey on Live, green on Studio)", () => {
    const reader = { spokane: { agency: 'spokane', now: 0, routes: { '1': [{ directionId: 0, gap: null }, { directionId: 1, gap: null }], '4': [{ directionId: 0, gap: gap(20) }] } } };
    const card = new Map([[0, new Map([['a', gap(14)], ['b', gap(23)]])], [1, new Map([['c', gap(10)]])]]);
    const out = withOpenRouteGaps(reader, 'spokane', ['1'], card);
    expect(slowerDirectionGap(out.spokane.routes['1'])).toEqual(gap(23));
    expect(out.spokane.routes['4']).toBe(reader.spokane.routes['4']);
    // No card reading: the reader's answer stands.
    expect(withOpenRouteGaps(reader, 'spokane', ['1'], new Map())).toBe(reader);
    expect(read('src/apps/live/LiveVehicles.tsx')).toContain('return withOpenRouteGaps(gapsByAgency, slug, keys, destinationGaps)');
  });

  it('both Studio segment paths colour through liveGapColour', () => {
    const src = read('src/utils/liveFrequencyColours.ts');
    expect(src.match(/color: liveGapColour\(gap, mode\)/g)).toHaveLength(2);
  });
});

describe('main Live network colours from each agency\u2019s gaps-now (CIV-6107)', () => {
  const gaps = {
    ttc: { agency: 'ttc', now: 0, routes: { '504': [{ directionId: 0, gap: gap(6) }, { directionId: 1, gap: gap(12) }], '509': [{ directionId: 0, gap: null }] } },
    yrt: null,
    nowhere: { agency: 'nowhere', now: 0, routes: {} },
  };

  it('colours each measured direction, and a route by its slower direction (its list dot\u2019s figure)', () => {
    const { directions, routes } = liveNetworkColours(gaps, 'default');
    expect(directions.map(d => [d.agency, d.route, d.directionId, d.color, d.rank])).toEqual([
      ['ttc', '504', 0, headwayToTierColor(6, 'default'), 6],
      ['ttc', '504', 1, headwayToTierColor(12, 'default'), 12],
    ]);
    // 509 has no reading in either direction: no entry, so the map draws it grey.
    expect(routes).toEqual([{ agency: 'ttc', route: '504', color: headwayToTierColor(12, 'default'), rank: 12 }]);
  });

  it('no answers anywhere: no colours at all', () => {
    expect(liveNetworkColours({}, 'default')).toEqual({ directions: [], routes: [] });
    expect(liveNetworkColours({ ttc: null }, 'default')).toEqual({ directions: [], routes: [] });
  });

  it('the slower direction is the larger median, longest breaking a tie', () => {
    expect(slowerDirectionGap([{ directionId: 0, gap: gap(10, 12) }, { directionId: 1, gap: gap(10, 20) }])).toEqual(gap(10, 20));
    expect(slowerDirectionGap([{ directionId: 0, gap: null }])).toBeNull();
  });
});

describe('the paint expressions: live colours, grey otherwise (CIV-6107)', () => {
  const { directions, routes } = liveNetworkColours({ ttc: { agency: 'ttc', now: 0, routes: { '504': [{ directionId: 0, gap: gap(6) }, { directionId: 1, gap: gap(12) }] } } }, 'default');

  it('match agency, route and direction to that direction\u2019s live colour, grey last', () => {
    const expr = buildLiveGapColourExpression(directions, NOT_MEASURED_LINE_COLOUR);
    expect(expr[0]).toBe('case');
    expect(expr.at(-1)).toBe(NOT_MEASURED_LINE_COLOUR);
    const json = JSON.stringify(expr);
    expect(json).toContain(headwayToTierColor(6, 'default'));
    expect(json).toContain('"routeId"');
    expect(json).toContain('"directionId"');
    // Route-id matches come before short-name matches, so an id key wins where both could read.
    expect(json.indexOf('"routeId"')).toBeLessThan(json.indexOf('"routeShortName"'));
  });

  it('a picked route colours by its slower direction, whatever the direction', () => {
    const expr = buildLiveGapColourExpression(routes, NOT_MEASURED_LINE_COLOUR);
    expect(JSON.stringify(expr)).toContain(headwayToTierColor(12, 'default'));
    expect(JSON.stringify(expr)).not.toContain('"directionId"');
  });

  it('with no reading the colour is the grey alone, never a scheduled tier colour', () => {
    expect(buildLiveGapColourExpression([], NOT_MEASURED_LINE_COLOUR)).toBe(NOT_MEASURED_LINE_COLOUR);
    expect(buildLiveGapRankExpression([])).toBe(-1);
  });

  it('ranks the slower direction on top, no reading under every measured line', () => {
    const rank = buildLiveGapRankExpression(directions);
    expect(rank[0]).toBe('case');
    expect(rank.at(-1)).toBe(-1);
    expect(JSON.stringify(rank)).toContain('12');
  });
});

describe('both pages, one path (CIV-6107 guard)', () => {
  it('Studio colours through the segment functions over liveGapColour', () => {
    const studio = read('src/apps/studio/Live.tsx');
    expect(studio).toMatch(/liveFrequencySegments\(/);
    expect(studio).toMatch(/networkFrequencySegments\(/);
  });

  it('main Live asks each agency once and hands that answer to the map', () => {
    const vehicles = read('src/apps/live/LiveVehicles.tsx');
    expect(vehicles.match(/useLiveGapsNowMany\(/g)).toHaveLength(1);
    // CIV-6048: the agencies with a vehicle on screen, never narrowed by the search box.
    expect(vehicles).toContain('useLiveGapsNowMany(gapAgencies, active)');
    expect(read('src/apps/live/liveVehicles/useLiveListModel.ts')).toContain('const gapAgencies = useMemo');
    expect(vehicles).toContain('gapsByAgency: mapGaps }');
    expect(read('src/hooks/useLiveGapsNow.ts')).toContain('for (const agency of slugs) void readGapsNow(agency)');
    // The route list's dot reads that same single answer (its slower direction), so dot and line cannot differ.
    expect(vehicles).toContain('gaps={routeListGaps}');
    expect(vehicles).toContain('keys: [geoKey ? splitRouteKey(geoKey).routeId : null, g.routeShortName]');
    expect(read('src/apps/live/liveVehicles/RouteGroupList.tsx')).toContain('gaps?: ReadonlyMap<string, LiveRowGap>');
    expect(read('src/components/Interval/MapCanvas.tsx')).toContain('liveRoutesOnly || pageView ? liveOverlay?.gapsByAgency : undefined');
  });

  it('the map paints the live colours only while Live is on, grey with no reading', () => {
    const styling = read('src/components/Interval/map/useRouteStyling.ts');
    expect(styling).toContain('liveRoutesOnly || liveGaps ? liveNetworkColours(liveGaps ?? {}, colorMode) : null');
    expect(styling).toContain('buildLiveGapColourExpression(liveColours.directions, NOT_MEASURED_LINE_COLOUR)');
    // The scheduled section colours stand down in Live, so no scheduled colour shows as live.
    expect(styling).toContain("'route-segments-layer', 'selected-route-segments-layer'");
    expect(styling).toContain("liveRoutesOnly ? 'none' : 'visible'");
  });

  it('the lines Live draws put the measured direction on top, and Studio gives them the same answer', () => {
    const styling = read('src/components/Interval/map/useRouteStyling.ts');
    expect(styling).toContain("map.setLayoutProperty(id, 'line-sort-key', live?.rank as any)");
    expect(read('src/apps/studio/Live.tsx')).toContain('setLineGaps(lineGaps)');
  });

  it('the key says Frequency now in Live, with its grey line named', () => {
    expect(read('src/apps/Interval.tsx')).toContain('live={liveRoutesOnly}');
    const legend = read('src/components/Interval/PersistentMapLegend.tsx');
    expect(legend).toContain('MAP_KEY_FREQUENCY_NOW');
    expect(legend).toContain('NOT_MEASURED_LABEL');
    expect(legend).toContain('live ? NOT_MEASURED_LABEL');
  });
});

import { routeFilterColourHeadway } from '../../../shared/routeHeadwayFilter';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSectionColourFeatures, rank, runExtent, sectionRuns, sectionTiers, periodSectionProps, tierOfHeadway } from '../sectionColours';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { TRUNK_FILTER_ENABLED } from '../../../shared/rules/flags';

const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, 'fixtures', `${name}.json`), 'utf8')) as GeoJSON.FeatureCollection;
const byLine = (features: ReturnType<typeof buildSectionColourFeatures>) => {
  const out: Record<string, string[]> = {};
  for (const f of features) { const k = `${f.properties.directionId} ${f.properties.headsign}`; (out[k] ??= []).push(f.properties.tier); }
  for (const k of Object.keys(out)) out[k].sort();
  return out;
};

// CIV-152: sections whose every-gap grade differs from the route's own tier, judged by the
// slower direction.

describe('sectionRuns', () => {
  it('cuts the line where the grade changes and keeps the sections that differ from the route tier', () => {
    // Trunk graded 10, branch 20 on a route graded 20: the trunk draws green, the branch is the base line.
    expect(sectionRuns(['10', '10', '10', '20', '20', '20'], '20', [8, 8, 9, 20, 20, 20])).toEqual([{ from: 0, to: 2, tier: '10', headway: 9 }]);
    // The same stops on a route graded 10: the branch draws orange.
    expect(sectionRuns(['10', '10', '10', '20', '20', '20'], '10')).toEqual([{ from: 3, to: 5, tier: '20', headway: null }]);
    // Every stop graded like the route (IndyGo Red: tier 15 at every stop): nothing.
    expect(sectionRuns(['15', '15', '15', '15'], '15')).toEqual([]);
    // Each grade change starts a new section.
    expect(sectionRuns(['10', '20', '15', '10'], '10')).toEqual([{ from: 1, to: 1, tier: '20', headway: null }, { from: 2, to: 2, tier: '15', headway: null }]);
  });

  it('a stop with no grade inside the line takes the worse neighbour; a gradeless tail is limited', () => {
    expect(sectionRuns(['10', null, '20', '20'], '10')).toEqual([{ from: 1, to: 3, tier: '20', headway: null }]);
    // Two gradeless stops at the end: limited service, in the infrequent colour.
    expect(sectionRuns(['10', '10', '10', null, null], '10')).toEqual([{ from: 3, to: 4, tier: 'infrequent', headway: null }]);
    // A single gradeless last stop is the terminal, not a tail.
    expect(sectionRuns(['10', '10', '10', null], '10')).toEqual([]);
    // A gradeless first stop with a reading problem is still a limited head.
    expect(sectionRuns([null, '10', '10', '10'], '10')).toEqual([{ from: 0, to: 0, tier: 'infrequent', headway: null }]);
    // Drop-off-only stops (#879) take the neighbour's grade at either end, however many in a row.
    expect(sectionRuns([null, '10', '10', '10'], '10', [], [true, false, false, false])).toEqual([]);
    expect(sectionRuns([null, null, '10', '10'], '10', [], [true, true, false, false])).toEqual([]);
    // CIV-224: a drop-off-only stop's arrival value never sets the section's headway.
    expect(sectionRuns(['20', null, '20', '10'], '10', [20, 45, 18, 8], [false, true, false, false]))
      .toEqual([{ from: 0, to: 2, tier: '20', headway: 20 }]);
    expect(sectionRuns(['10', '10', null, null], '10', [], [false, false, true, true])).toEqual([]);
    // A drop-off-only stop beside a graded run inside the line joins the worse neighbour, as any interior stop does.
    expect(sectionRuns(['10', null, '20', '20'], '10', [], [false, true, false, false])).toEqual([{ from: 1, to: 3, tier: '20', headway: null }]);
    // Only the flagged stops change: a flagged terminal next to an unflagged gradeless tail keeps the tail limited.
    expect(sectionRuns(['10', '10', null, null], '10', [], [false, false, false, true])).toEqual([{ from: 2, to: 3, tier: 'infrequent', headway: null }]);
    expect(sectionRuns([null, null], '10')).toEqual([]);
  });
});

describe('runExtent', () => {
  it('runs from half way before the first stop to half way after the last; terminals at the stop', () => {
    const positions = [0, 0.2, 0.5, 1];
    expect(runExtent(positions, 0, 1)).toEqual([0, 0.35]);
    expect(runExtent(positions, 2, 3)).toEqual([0.35, 1]);
  });
});

const line = (over: Record<string, unknown>) => ({
  routeId: 'r', day: 'Weekday', tier: '10', ...over,
}) as any;

describe('sectionTiers', () => {
  it('reads the slower direction at the matching stop (#821) and the own grade where nothing pairs', () => {
    const p = line({ directionId: 0, stopOrder: ['a', 'b', 'c'], stopTiers: { a: '10', b: '10', c: '10' } });
    // The opposite direction serves the same stops: graded 20 at b.
    const q = line({ directionId: 1, stopOrder: ['c', 'b', 'a'], stopTiers: { c: '10', b: '20', a: '10' } });
    expect(sectionTiers(p, [q], new Map())).toEqual(['10', '20', '10']);
    // Two opposite patterns at b: the better one speaks for the direction.
    const q2 = line({ directionId: 1, stopOrder: ['c', 'b'], stopTiers: { c: '10', b: '15' } });
    expect(sectionTiers(p, [q, q2], new Map())).toEqual(['10', '15', '10']);
    // No opposite direction: own grades. A stop with no grade stays null.
    expect(sectionTiers(line({ directionId: 0, stopOrder: ['a', 'b'], stopTiers: { a: '10' } }), [], new Map())).toEqual(['10', null]);
  });

  it('pairs opposite stops by distance when the ids differ', () => {
    const coords = new Map([['a', { lat: 0, lon: 0 }], ['a2', { lat: 0.001, lon: 0 }], ['b', { lat: 0.5, lon: 0.5 }]]);
    const p = line({ directionId: 0, stopOrder: ['a', 'b'], stopTiers: { a: '10', b: '10' } });
    const q = line({ directionId: 1, stopOrder: ['b', 'a2'], stopTiers: { b: '10', a2: '30' } });
    expect(sectionTiers(p, [q], coords)).toEqual(['30', '10']);
  });
});

describe('buildSectionColourFeatures', () => {
  const coordsOf = (n: number) => Array.from({ length: n }, (_, i) => [i, 0]);
  const feature = (props: Record<string, unknown>, n = 6): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: coordsOf(n) }, properties: props,
  });
  const positions = [0, 0.2, 0.4, 0.6, 0.8, 1];
  const layers = {
    demo: {
      type: 'FeatureCollection' as const,
      features: [
        // A branch graded 20 whose first three stops are a trunk pooled every 10.
        feature({ routeId: 'r', directionId: 0, day: 'Weekday', tier: '20', headsign: 'Out', stopOrder: ['a', 'b', 'c', 'd', 'e', 'f'], stopPositions: positions,
          stopTiers: { a: '10', b: '10', c: '10', d: '20', e: '20', f: '20' }, stopHeadways: { a: 9, b: 10, c: 10, d: 20, e: 20, f: 20 } }),
        feature({ routeId: 'r', directionId: 1, day: 'Weekday', tier: '20', headsign: 'In', stopOrder: ['f', 'e', 'd', 'c', 'b', 'a'], stopPositions: positions,
          stopTiers: { f: '20', e: '20', d: '20', c: '10', b: '10', a: '10' }, stopHeadways: { f: 20, e: 20, d: 20, c: 10, b: 10, a: 10 } }),
        feature({ routeId: 'r', directionId: 0, day: 'Saturday', tier: '30', headsign: 'Out', stopOrder: ['a', 'b', 'c', 'd', 'e', 'f'], stopPositions: positions,
          stopTiers: { a: '30', b: '30', c: '30', d: '60', e: '60', f: '60' } }),
        // No stopTiers (data from before CIV-152): nothing is drawn.
        feature({ routeId: 's', directionId: 0, day: 'Weekday', tier: '20', headsign: 'Out', stopOrder: ['a', 'b', 'c', 'd', 'e', 'f'], stopPositions: positions,
          stopHeadways: { a: 9, b: 10, c: 10, d: 20, e: 20, f: 20 } }),
      ],
    },
  };

  it('draws one coloured piece per differing section, for the day shown, with the tier palette', () => {
    const out = buildSectionColourFeatures(layers, 'Weekday');
    expect(out).toHaveLength(2);
    expect(out.map(f => f.properties.tier)).toEqual(['10', '10']);
    expect(out[0].properties).toMatchObject({ agencySlug: 'demo', routeId: 'r', directionId: 0, headsign: 'Out', headway: 10, color: '#22863a' });
    // The start of the line to half way between c (0.4) and d (0.6).
    expect(out[0].geometry.coordinates[0]).toEqual([0, 0]);
    expect(out[0].geometry.coordinates.at(-1)).toEqual([2.5, 0]);
    expect(buildSectionColourFeatures(layers, 'Saturday').map(f => f.properties.tier)).toEqual(['60']);
  });

  it('honours the accept filter and empty input', () => {
    expect(buildSectionColourFeatures(layers, 'Weekday', 'default', p => p.routeId !== 'r')).toEqual([]);
    expect(buildSectionColourFeatures(undefined, 'Weekday')).toEqual([]);
  });
});

describe('tier order (rail 8 and 5)', () => {
  it('ranks every tier by value, infrequent and span last, so a streetcar graded 8 is not the worst', () => {
    const order = ['5', '8', '10', '15', '20', '30', '60', 'infrequent', 'span'];
    for (let i = 1; i < order.length; i++) expect(rank(order[i])).toBeGreaterThan(rank(order[i - 1]));
    // A streetcar at tier 8 with two stops graded 15 draws those stops as a slower section;
    // a bus at 10 whose first stops pool with a streetcar at 8 draws them as a faster one.
    expect(sectionRuns(['8', '8', '15', '15'], '8')).toEqual([{ from: 2, to: 3, tier: '15', headway: null }]);
    expect(sectionRuns(['8', '8', '10', '10'], '10')).toEqual([{ from: 0, to: 1, tier: '8', headway: null }]);
    expect(sectionRuns(['5', null, '5', '8'], '8')).toEqual([{ from: 0, to: 2, tier: '5', headway: null }]);
  });

  it('colours a tier-8 section with the frequent colour, not the infrequent one', () => {
    const streetcar: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.39, 43.6], [-79.38, 43.6], [-79.37, 43.6]] },
          properties: { routeId: '504', day: 'Weekday', directionId: 0, headsign: 'Dundas West', tier: '8', headway: 6, stopOrder: ['a', 'b', 'c', 'd'], stopPositions: [0, 0.33, 0.66, 1], stopTiers: { a: '8', b: '8', c: '15', d: '15' }, stopHeadways: { a: 6, b: 6, c: 12, d: 12 } } },
        ...['a', 'b', 'c', 'd'].map((id, i) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [-79.4 + i * 0.01, 43.6] }, properties: { stopId: id } })),
      ],
    };
    const out = buildSectionColourFeatures({ ttc: streetcar }, 'Weekday');
    expect(out.map(f => f.properties.tier)).toEqual(['15']);
    const better: GeoJSON.FeatureCollection = { ...streetcar, features: streetcar.features.map(f => (f.geometry.type === 'LineString' ? { ...f, properties: { ...f.properties, tier: '15', stopTiers: { a: '8', b: '8', c: '15', d: '15' } } } : f)) };
    const faster = buildSectionColourFeatures({ ttc: better }, 'Weekday');
    expect(faster.map(f => f.properties.tier)).toEqual(['8']);
    expect(faster[0].properties.color).toBe('#22863a');
  });

  it('draws nothing on a span route', () => {
    const span: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.4, 43.6], [-79.38, 43.6]] },
          properties: { routeId: '9', day: 'Weekday', directionId: 0, headsign: 'Depot', tier: 'span', headway: null, stopOrder: ['a', 'b'], stopPositions: [0, 1], stopTiers: { a: '30' }, stopHeadways: { a: 30 } } },
      ],
    };
    expect(buildSectionColourFeatures({ x: span }, 'Weekday')).toEqual([]);
  });
});

describe('named lines from processed data', () => {
  // Fixtures cut from dry-run previews of the #690 branch (route lines plus their stops).
  it('TTC 96 Wilson weekday: both York Mills patterns and the Carrier Dr, Humberline and Humber College patterns draw their every-10 trunk and every-15 stretches over a tier-20 line', () => {
    const out = buildSectionColourFeatures({ ttc: fixture('ttc-96-weekday') }, 'Weekday');
    expect(out).toHaveLength(15);
    expect(byLine(out)).toEqual({
      '0 York Mills via Martin Grove and Westhumber': ['10', '10', '15'],
      '0 York Mills via John Garland and Kipling': ['10', '10', '15'],
      '1 Carrier Dr via Kipling and John Garland': ['10', '10', '15'],
      '1 Humberline and Albion via Westhumber and Martin Grove': ['10', '10', '15'],
      '1 Humber College via Kipling and John Garland': ['10', '10', '15'],
    });
    // The two span patterns to Humber College draw nothing.
    expect(out.some(f => f.properties.headsign === 'Humber College')).toBe(false);
  });

  it('CTA J14 Saturday: the southbound line (tier 20) draws its every-15 stretch; the northbound patterns draw their every-20 stretches', () => {
    const out = buildSectionColourFeatures({ cta: fixture('cta-j14-saturday') }, 'Saturday');
    expect(byLine(out)).toEqual({
      '0 103rd Street & Stony Island Garage Terminal': ['15'],
      '1 Jefferson & Washington': ['20'],
      '1 Madison & Jefferson': ['15', '20'],
    });
  });

  it('IndyGo Red Line weekday: every stop grades like the line, so nothing is drawn', () => {
    expect(buildSectionColourFeatures({ indygo: fixture('indygo-red-weekday') }, 'Weekday')).toEqual([]);
  });

  it('the accept filter keeps one route, for its own day only', () => {
    const layers = { ttc: fixture('ttc-96-weekday') };
    expect(buildSectionColourFeatures(layers, 'Weekday', 'default', p => p.routeId === '96')).toHaveLength(15);
    expect(buildSectionColourFeatures(layers, 'Weekday', 'default', p => p.routeId === '52')).toHaveLength(0);
    expect(buildSectionColourFeatures(layers, 'Sunday')).toHaveLength(0);
  });
});

describe('period section colours (CIV-321 S3)', () => {
  // GO KI-like: an inner part every 30 at midday, the outer two stops every 60 (fewer trains).
  const line = (extra: Record<string, unknown> = {}): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [10, 0]] },
        properties: { routeId: 'KI', day: 'Weekday', directionId: 1, headsign: 'Union', tier: '30', headway: 30,
          stopOrder: ['k', 'g', 'b', 'u'], stopPositions: [0, 0.3, 0.6, 1], stopTiers: { k: '30', g: '30', b: '30', u: '30' },
          directionFilterHeadwayByPeriod: { midday: 30, amPeak: 30 },
          stretchStopPeriodValues: { midday: '60*2,30*2', amPeak: '30*4' }, ...extra } },
    ],
  });

  it('maps headways to the palette tiers', () => {
    expect([8, 10, 12, 30, 45, 61, null].map(tierOfHeadway)).toEqual(['10', '10', '15', '30', '60', 'infrequent', null]);
  });

  it('colours the outer section by its own midday trains, and nothing extra where every stop matches', () => {
    const midday = buildSectionColourFeatures({ go: line() }, 'Weekday', 'default', undefined, 'midday');
    expect(midday.map(f => f.properties.tier)).toEqual(['60']);
    expect(midday[0].properties.headway).toBe(60);
    expect(buildSectionColourFeatures({ go: line() }, 'Weekday', 'default', undefined, 'amPeak')).toEqual([]);
  });

  it('#1503: colours no section as regular where the route has no regular service in the period (GO Barrie PM peak)', () => {
    // Release release-mwgrzbgq: northbound reads every 51-56 between Union and Aurora, southbound has only stray trips, so the
    // route has no PM peak value and the card reads "Irregular" for both directions.
    const barrie = fixture('go-br-weekday');
    expect(barrie.features.some(f => f.properties?.stopId == null && f.properties?.routeFilterHeadwayByPeriod?.pmPeak == null)).toBe(true);
    expect(buildSectionColourFeatures({ go: barrie }, 'Weekday', 'default', undefined, 'pmPeak')).toEqual([]);
    // The same line in a period the route runs regularly is still coloured by its sections' own values.
    expect(buildSectionColourFeatures({ go: line({ routeFilterHeadwayByPeriod: { midday: 30 } }) }, 'Weekday', 'default', undefined, 'midday').map(f => f.properties.tier)).toEqual(['60']);
    expect(buildSectionColourFeatures({ go: line({ routeFilterHeadwayByPeriod: { midday: null } }) }, 'Weekday', 'default', undefined, 'midday')).toEqual([]);
  });

  it('keeps one colour on data without per-stop period values or without a period value', () => {
    expect(buildSectionColourFeatures({ go: line({ stretchStopPeriodValues: undefined }) }, 'Weekday', 'default', undefined, 'midday')).toEqual([]);
    expect(buildSectionColourFeatures({ go: line({ directionFilterHeadwayByPeriod: { midday: null } }) }, 'Weekday', 'default', undefined, 'midday')).toEqual([]);
  });

  it('CIV-1350: a stop inside the line with no overnight value is infrequent, never a better neighbour', () => {
    // Night buses every 20; stop c has no overnight value (its first night bus is after 3:00 with nothing before).
    const night = (values: string, extra: Record<string, unknown> = {}): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [10, 0]] },
          properties: { routeId: 'N1', day: 'Weekday', directionId: 0, headsign: 'East', tier: '20', headway: 20,
            stopOrder: ['a', 'b', 'c', 'd', 'e'], stopPositions: [0, 0.25, 0.5, 0.75, 1], stopTiers: { a: '20', b: '20', c: '20', d: '20', e: '20' },
            directionFilterHeadwayByPeriod: { overnight: 20, midday: 20 },
            stretchStopPeriodValues: { overnight: values, midday: values }, ...extra } },
      ],
    });
    const at = (fc: GeoJSON.FeatureCollection, period: 'overnight' | 'midday') =>
      buildSectionColourFeatures({ x: fc }, 'Weekday', 'default', undefined, period).map(f => [f.properties.tier, f.properties.headway]);
    // The null stop draws infrequent with no number of its own.
    expect(at(night('20*2,,20*2'), 'overnight')).toEqual([['infrequent', null]]);
    // The same null in another period keeps the worse-neighbour rule.
    expect(at(night('20*2,,20*2'), 'midday')).toEqual([]);
    // A null terminal keeps its neighbour's grade; a drop-off-only null stop too (#879).
    expect(at(night('20*4,'), 'overnight')).toEqual([]);
    expect(at(night('20*2,,20*2', { dropOffOnlyStops: ['c'] }), 'overnight')).toEqual([]);
    // A null run at the start is limited, as before.
    expect(at(night(',,20*3'), 'overnight')).toEqual([['infrequent', null]]);
  });

  // CIV-2994 (replaces #1839's faster-only rule): a direction that is one piece colours every stop as the piece. CapMetro 801
  // weekday evening: the last stops read 15 because more of their gaps fall before the 9 PM drop from 15 to 20; the piece reads 20.
  it('colours every stop as its piece where the direction is one piece, faster or slower', () => {
    const piece = (v: number) => ({ pieces: [{ kind: 'trunk', index: 0, stopCount: 4, refStop: 'g', periods: { midday: { t: 'reading', v } } }] });
    const fast = line({ stretchStopPeriodValues: { midday: '30*2,15*2' }, pieceReadings: piece(30) }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(fast, 'midday')!.stopTiers).toEqual({ k: '30', g: '30', b: '30', u: '30' });
    const slow = line({ stretchStopPeriodValues: { midday: '60*2,30*2' }, pieceReadings: piece(30) }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(slow, 'midday')!.stopTiers).toEqual({ k: '30', g: '30', b: '30', u: '30' });
    // A stop with no value in the period gets none from the piece.
    const gap = line({ stretchStopPeriodValues: { midday: ',30*3' }, pieceReadings: piece(30) }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(gap, 'midday')!.stopTiers).toEqual({ g: '30', b: '30', u: '30' });
    // Two pieces (a branch): each stop keeps its own value.
    const branched = line({ stretchStopPeriodValues: { midday: '30*2,15*2' }, pieceReadings: { pieces: [...piece(30).pieces, { ...piece(15).pieces[0], kind: 'branch', index: 1 }] } }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(branched, 'midday')!.stopTiers).toEqual({ k: '30', g: '30', b: '15', u: '15' });
    // Two pieces, but the branch runs no trip in this period: the direction is one piece in it, so one colour.
    const branchOff = line({ stretchStopPeriodValues: { midday: '30*2,15*2' }, pieceReadings: { pieces: [...piece(30).pieces, { ...piece(15).pieces[0], kind: 'branch', index: 1, periods: { amPeak: { t: 'reading', v: 15 } } }] } }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(branchOff, 'midday')!.stopTiers).toEqual({ k: '30', g: '30', b: '30', u: '30' });
    // CIV-6022 (#1861): steady service that starts partway through the period (a tail reading) is never drawn
    // slower than its line, the filter's figure (Spokane 1 eastbound, AM peak: 18 over the line's 9).
    const tailPiece = { pieces: [{ ...piece(18).pieces[0], periods: { midday: { t: 'tail', v: 18, every: 10, from: 378 } } }] };
    const tailLine = line({ stretchStopPeriodValues: { midday: '15*2,10*2' }, pieceReadings: tailPiece, directionFilterHeadwayByPeriod: { midday: 8 }, routeFilterHeadwayByPeriod: { midday: 9 }, routeTrunkHeadwayByPeriod: { midday: 9 }, headwayByPeriod: { midday: 9 } });
    const tail = periodSectionProps(tailLine.features[0].properties as unknown as ShapeProperties, 'midday')!;
    expect(tail.stopHeadways).toEqual({ k: 9, g: 9, b: 9, u: 9 });
    expect(new Set(Object.values(tail.stopTiers!))).toEqual(new Set([tail.tier]));
    expect(buildSectionColourFeatures({ x: tailLine }, 'Weekday', 'default', undefined, 'midday')).toEqual([]);
    // A wait the filter counts (the edge-wait mask) still sets the colour: Spokane 28, every 15 from 6:42 AM after a 42 min wait.
    const waits = { ...tailLine.features[0].properties, routeEdgeWaitFailByPeriod: { midday: 15 } } as unknown as ShapeProperties;
    const counted = periodSectionProps(waits, 'midday')!;
    expect(routeFilterColourHeadway(waits, 'midday')).toBeGreaterThan(18);
    expect(counted.tier).toBe('60');
    // A direction faster than its line (the line takes the slower direction) keeps its own colour.
    expect(counted.stopHeadways!.k).toBe(18);
    // CIV-2994 B (Ryan, 2026-11-27, "1"): one piece that has no reading in the period ("limited") takes the card's figure (Nanaimo 40
    // toward Downtown, PM peak: the card says every 15, 17 stops read 30 over a 30 vs 29 minute gap).
    const limitedPiece = { pieces: [{ ...piece(30).pieces[0], periods: { midday: { t: 'limited' } } }] };
    const limited = line({ stretchStopPeriodValues: { midday: '30*2,15*2' }, pieceReadings: limitedPiece, headwayByPeriod: { midday: 15 }, headwayByPeriodSustained: { midday: true } }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(limited, 'midday')!.stopTiers).toEqual({ k: '15', g: '15', b: '15', u: '15' });
    // If the card has no figure either, each stop keeps its own value.
    const noFigure = line({ stretchStopPeriodValues: { midday: '30*2,15*2' }, pieceReadings: limitedPiece, headwayByPeriod: { midday: null } }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(noFigure, 'midday')!.stopTiers).toEqual({ k: '30', g: '30', b: '15', u: '15' });
  });

  // CIV-3255 (#1847, Ryan, 2026-11-28, "1"): a trunk and branches colour each part as one, from its own figure. Spokane 20 weekday midday
  // toward SFCC: Government Way read 15 and 16 stop by stop, the trunk reads 16, so it is one colour (the every-20 band).
  it('colours each part of a direction with branches as one: trunk stops as the trunk, own-branch stops as the branch', () => {
    const trunk = (v: number | 'limited') => ({ kind: 'trunk', index: 0, stopCount: 2, refStop: 'k', periods: { midday: v === 'limited' ? { t: 'limited' } : { t: 'reading', v } } });
    const branch = (v: number | 'limited', stops?: string[]) => ({ kind: 'branch', index: 0, stopCount: 2, refStop: 'b', ...(stops ? { stops } : {}), periods: { midday: v === 'limited' ? { t: 'limited' } : { t: 'reading', v } } });
    const row = (extra: Record<string, unknown>) => line({ stretchStopPeriodValues: { midday: '15,16,15,30' }, trunkStopMask: '1*2,*2', ...extra }).features[0].properties as unknown as ShapeProperties;
    expect(periodSectionProps(row({ pieceReadings: { pieces: [trunk(16), branch(20, ['b', 'u'])] } }), 'midday')!.stopTiers).toEqual({ k: '20', g: '20', b: '20', u: '20' });
    expect(periodSectionProps(row({ pieceReadings: { pieces: [trunk(16), branch(20, ['b', 'u'])] } }), 'midday')!.stopHeadways).toEqual({ k: 16, g: 16, b: 20, u: 20 });
    // A part with no reading in the period keeps each of its stops' own values; so does a branch whose stops another row carries.
    expect(periodSectionProps(row({ pieceReadings: { pieces: [trunk(16), branch('limited', ['b', 'u'])] } }), 'midday')!.stopHeadways).toEqual({ k: 16, g: 16, b: 15, u: 30 });
    expect(periodSectionProps(row({ pieceReadings: { pieces: [trunk('limited'), branch(20)] } }), 'midday')!.stopHeadways).toEqual({ k: 15, g: 16, b: 15, u: 30 });
    // A row drawn along its full line: its stops are the full line's, the mask follows its own, so trunk stops match by id.
    const full = { ...row({ pieceReadings: { pieces: [trunk(16), branch(20, ['b', 'u'])] } }), stopOrder: ['x', 'k', 'g', 'b', 'u'], stretchStopPeriodValues: { midday: '12,15,16,15,30' } } as ShapeProperties;
    expect(periodSectionProps(full, 'midday', ['k', 'g', 'b', 'u'])!.stopHeadways).toEqual({ x: 12, k: 16, g: 16, b: 20, u: 20 });
    // A branch before the trunk (an origin leg) and no mask at all.
    expect(periodSectionProps(row({ trunkStopMask: ',,1*2', pieceReadings: { pieces: [trunk(16), branch(20, ['k', 'g'])] } }), 'midday')!.stopHeadways).toEqual({ k: 20, g: 20, b: 16, u: 16 });
    expect(periodSectionProps(row({ trunkStopMask: undefined, pieceReadings: { pieces: [trunk(16), branch(20, ['b', 'u'])] } }), 'midday')!.stopHeadways).toEqual({ k: 15, g: 16, b: 20, u: 20 });
  });

  it('reads the same run-length values the pipeline writes', () => {
    const p = periodSectionProps(line().features[0].properties as unknown as ShapeProperties, 'midday')!;
    expect(p.stopTiers).toEqual({ k: '60', g: '60', b: '30', u: '30' });
    expect(p.tier).toBe('30');
  });
});

describe('sections along a display-only full line (CIV-321 S4)', () => {
  const layer = (): GeoJSON.FeatureCollection => ({
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'LineString', coordinates: [[4, 0], [10, 0]] },
        properties: { routeId: 'KI', day: 'Weekday', directionId: 1, headsign: 'Union', tier: '30', headway: 30,
          stopOrder: ['m', 'b', 'u'], stopPositions: [0, 0.5, 1], stopTiers: { m: '30', b: '30', u: '30' },
          directionFilterHeadwayByPeriod: { midday: 30 },
          fullLine: [[0, 0], [10, 0]], fullStopOrder: ['k', 'g', 'm', 'b', 'u'], fullStopPositions: [0, 0.2, 0.4, 0.7, 1],
          stretchStopPeriodValues: { midday: '180*2,30*3' } } },
    ],
  });
  it('draws the whole full line in its section colours, including the part matching the route tier', () => {
    const out = buildSectionColourFeatures({ go: layer() }, 'Weekday', 'default', undefined, 'midday');
    expect(out.map(f => f.properties.tier)).toEqual(['infrequent', '30']);
    expect(out[0].geometry.coordinates[0]).toEqual([0, 0]);
  });
});

// #2201 (CIV-4247): sections skip the tier the base line is drawn in. With the main-line look on, the base line reads the
// trunk, so a slower branch run is drawn over it in its own colour. Real TTC 123 weekday properties (trunk every 10 at midday
// against the route's 20), with a direction whose first two stops read 10 and last two 20.
describe('periodSectionProps: the tier sections skip is the base line\'s', () => {
  const fixture = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/ttc-123-weekday.json'), 'utf8')) as GeoJSON.FeatureCollection;
  const real = fixture.features.find(f => f.geometry.type === 'LineString' && (f.properties as any).stopId == null)!.properties as any;
  const props = { ...real, stopOrder: ['a', 'b', 'c', 'd'], stretchStopPeriodValues: { midday: '10*2,20*2' }, pieceReadings: undefined } as ShapeProperties;

  it('reads the trunk where the main-line look is on, the route value where it is off', () => {
    const tier = periodSectionProps(props, 'midday')!.tier!;
    expect(tier).toBe(tierOfHeadway(TRUNK_FILTER_ENABLED ? real.routeTrunkHeadwayByPeriod.midday : real.routeFilterHeadwayByPeriod.midday));
    // With the trunk as the skipped tier, the branch's 20-minute stops form a run drawn in their own colour.
    if (TRUNK_FILTER_ENABLED) expect(sectionRuns(['10', '10', '20', '20'], tier)).toEqual([{ from: 2, to: 3, tier: '20', headway: null }]);
  });
});

// Guard (CIV-4247, Ryan 2026-12-06: "main shared stretvh should be treated as one and then branches as another where they
// split off from main stretch and I have said this already many times"). With the main stretch's tier as the line's own,
// the main stretch draws no section of its own (it reads as one), and a slower branch from where it splits off draws in
// its own colour. Holds whatever the build's flags are.
describe('guard: the main stretch reads as one, each branch on its own (CIV-4247)', () => {
  const main = tierOfHeadway(10)!;
  const branch = tierOfHeadway(20)!;

  it('a main stretch in the line\'s own tier draws no section of its own', () => {
    expect(sectionRuns([main, main, main, main], main)).toEqual([]);
  });

  it('a slower branch draws in its own colour from where it splits off, to its end', () => {
    expect(sectionRuns([main, main, branch, branch], main)).toEqual([{ from: 2, to: 3, tier: branch, headway: null }]);
  });

  it('the main stretch never takes the slower branch\'s colour', () => {
    expect(sectionRuns([main, main, branch, branch], main).some(run => run.from < 2)).toBe(false);
  });
});

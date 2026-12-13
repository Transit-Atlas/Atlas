import { describe, expect, it } from 'vitest';
import { dedupeMapContextByDisplay, drawnAgencySlugs, getMapContextAgencies, getMapContextAgenciesFromFeatures, isMapContextOutsideClick } from '../mapContext';
import { agencyCredits } from '../../../shared/agencyCredits';
import { routeLabels } from '../../../shared/format';

const agencies = [
  { slug: 'near', name: 'Near Transit', center: [43, -79] as [number, number], url: '' },
  { slug: 'far', name: 'Far Transit', center: [43, -80] as [number, number], url: '' },
];

describe('mapContext', () => {
  it('keeps the panel open for clicks inside it and closes for outside clicks', () => {
    const panel = document.createElement('div');
    const child = document.createElement('button');
    panel.appendChild(child);

    expect(isMapContextOutsideClick(panel, child)).toBe(false);
    expect(isMapContextOutsideClick(panel, document.body)).toBe(true);
  });

  it('counts unique routes whose shapes intersect the viewport', () => {
    const result = getMapContextAgencies(agencies, {
      near: {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.5, 43], [-79.4, 43.1]] }, properties: { routeId: '1', day: 'Weekday' } },
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.5, 43], [-79.4, 43.1]] }, properties: { routeId: '1', day: 'Weekday' } },
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.5, 43], [-79.4, 43.1]] }, properties: { routeId: '2', day: 'Weekday' } },
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-79.5, 43], [-79.4, 43.1]] }, properties: { routeId: '3', day: 'Saturday' } },
        ],
      },
      far: {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-80.5, 43], [-80.4, 43.1]] }, properties: { routeId: '9', day: 'Weekday' } },
        ],
      },
    } as any, { s: 42.9, w: -79.6, n: 43.2, e: -79.3 }, 'Weekday');

    expect(result).toEqual([{
      slug: 'near',
      name: 'Near Transit',
      display: { primary: 'Near Transit' },
      routeCount: 2,
      routes: [
        { key: 'near::1', agencySlug: 'near', agencyName: 'Near Transit', shortName: '1', longName: null, label: { primary: '1', secondary: undefined, text: '1' }, routeType: undefined },
        { key: 'near::2', agencySlug: 'near', agencyName: 'Near Transit', shortName: '2', longName: null, label: { primary: '2', secondary: undefined, text: '2' }, routeType: undefined },
      ],
    }]);
  });

  it('collapses route IDs with the same rider-visible label in the count and list', () => {
    const route = (id: string, shortName: string) => ({ key: `a::${id}`, agencySlug: 'a', agencyName: 'A', shortName, longName: null, label: routeLabels({ shortName, longName: null }) });
    const [agency] = dedupeMapContextByDisplay([{ slug: 'a', name: 'A', routeCount: 3, routes: [route('1', '301'), route('2', '301'), route('3', '302')] }]);
    expect(agency.routeCount).toBe(2);
    expect(agency.routes.map(r => r.key)).toEqual(['a::1', 'a::3']);
  });
});

describe('routes drawn by segment layers (#1090)', () => {
  const line = (props: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { agencySlug: 'yrt', ...props } });
  const agencies = [{ slug: 'yrt', name: 'York Region Transit' }] as any;

  it('names a route drawn only by its qualifying segments from the names the piece carries', () => {
    const [agency] = getMapContextAgenciesFromFeatures(agencies, [line({ routeId: 'r-purple', routeBranch: null, routeShortName: 'Purple', routeLongName: 'Viva Purple', routeType: 3 })]);
    expect(agency.routes.map(r => r.label.text)).toEqual([expect.stringContaining('Purple')]);
  });
  it('a full line names the row even when a segment piece comes first, and a piece without a branch is not a second route', () => {
    const [agency] = getMapContextAgenciesFromFeatures(agencies, [
      line({ routeId: '1', routeShortName: '1', routeLongName: 'Yonge', routeType: 3 }), // a section piece: no routeBranch
      line({ routeId: '1', routeBranch: 'A', routeShortName: '1', routeLongName: 'Yonge', routeType: 3 }),
    ].reverse());
    expect(agency.routes).toHaveLength(1);
    expect(agency.routeCount).toBe(1);
  });
});

describe('a parent agency in view is one entry (CIV-1963)', () => {
  const line = (slug: string, props: Record<string, unknown>): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { agencySlug: slug, routeBranch: null, routeType: 3, ...props } });
  const agencies = [
    { slug: 'nyct-bus-manhattan', name: 'MTA NYCT Bus (Manhattan)', parentAgency: 'mta-new-york' },
    { slug: 'mta-bus-company', name: 'MTA Bus Company', parentAgency: 'mta-new-york' },
    { slug: 'nj-transit-bus', name: 'NJ Transit' },
  ] as any;

  it('lists the feeds under the parent and counts a route in two of them once', () => {
    const list = getMapContextAgenciesFromFeatures(agencies, [
      line('nyct-bus-manhattan', { routeId: 'M106', routeShortName: 'M106', routeLongName: 'East Harlem - UWS' }),
      line('mta-bus-company', { routeId: 'M106-b', routeShortName: 'M106', routeLongName: 'East Harlem - UWS' }),
      line('mta-bus-company', { routeId: 'Q10', routeShortName: 'Q10', routeLongName: 'Kew Gardens - JFK' }),
      line('nj-transit-bus', { routeId: '158', routeShortName: '158', routeLongName: 'Fort Lee' }),
    ]);
    expect(list.map(a => [a.name, a.routeCount])).toEqual([['MTA New York', 2], ['NJ Transit', 1]]);
    expect(list[0].members).toEqual(['nyct-bus-manhattan', 'mta-bus-company']);
  });
});

describe('when the map count pills show (CIV-1967)', () => {
  it('waits for a measured count, and while agencies load shows only a count above zero', async () => {
    const { mapCountsReady } = await import('../mapContext');
    expect(mapCountsReady({ showMapContext: true, isLoading: true, inViewRouteCount: null })).toBe(false);
    expect(mapCountsReady({ showMapContext: true, isLoading: true, inViewRouteCount: 0 })).toBe(false);
    expect(mapCountsReady({ showMapContext: true, isLoading: true, inViewRouteCount: 332 })).toBe(true);
    expect(mapCountsReady({ showMapContext: true, isLoading: false, inViewRouteCount: 0 })).toBe(true);
    expect(mapCountsReady({ showMapContext: true, isLoading: false, inViewRouteCount: null })).toBe(false);
    expect(mapCountsReady({ showMapContext: false, isLoading: true, inViewRouteCount: null })).toBe(false);
    expect(mapCountsReady({ showMapContext: false, isLoading: false, inViewRouteCount: null })).toBe(true);
  });
});

describe("the map pill's agency credits follow the drawn routes (CIV-3120)", () => {
  const line = (slug: string, routeId: string): GeoJSON.Feature => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { agencySlug: slug, routeId, routeShortName: routeId } });
  const lic = { url: 'https://example.org/terms', attribution: 'required' as const, checkedOn: '2026-11-27', name: 'Terms' };
  const credited = [{ slug: 'bct', name: 'BC Transit (Terrace)', dataLicense: lic }, { slug: 'ttc', name: 'Toronto Transit Commission', dataLicense: lic }] as any;

  it('credits no agency when 0 routes are drawn, even with its area on screen', () => {
    const slugs = drawnAgencySlugs(getMapContextAgenciesFromFeatures(credited, []));
    expect(slugs).toEqual([]);
    expect(agencyCredits(credited, slugs)).toEqual([]);
  });

  it('credits only the agencies with at least one route drawn', () => {
    const slugs = drawnAgencySlugs(getMapContextAgenciesFromFeatures(credited, [line('ttc', '504')]));
    expect(slugs).toEqual(['ttc']);
    expect(agencyCredits(credited, slugs).map(c => c.slug)).toEqual(['ttc']);
  });
});

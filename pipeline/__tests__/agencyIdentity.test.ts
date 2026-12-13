import { describe, expect, it } from 'vitest';
import {
  configCenter,
  configNames,
  feedNameMismatch,
  homeCheck,
  HOME_MAX_KM,
  normalizeFeedUrl,
  sharedFeeds,
  visibleSharedFeeds,
  wrongPlace,
  type LatLon,
} from '../agencyIdentity.js';
import { evaluateAgency, summarizeArtifact, type GateFlag } from '../releaseDiff.js';

const TODAY = '20261129';
const names = (flags: GateFlag[]) => flags.map(f => `${f.slug}:${f.flag}:${f.level}`).sort();

// Breeze Transit (Sarasota) config center, and stops from Space Coast Area Transit (Brevard), the #1982 mix-up.
const SARASOTA: LatLon = [27.34, -82.53];
const BREVARD_STOPS: LatLon[] = [[28.08, -80.6], [28.35, -80.72], [28.61, -80.81], [27.95, -80.66]];
const SARASOTA_STOPS: LatLon[] = [[27.33, -82.54], [27.08, -82.2], [27.49, -82.57]];

/** A route artifact with one line and the given stops, as summarizeArtifact reads it. */
function artifact(stops: LatLon[], routeId = '1'): { geojson: string; stopsJson: string } {
  const coords = stops.map(([lat, lon]) => [lon, lat]);
  return {
    geojson: JSON.stringify({ atlasSchemaVersion: 2, features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: { routeId, day: 'Weekday', headway: 30, tier: '30' } }] }),
    stopsJson: JSON.stringify(Object.fromEntries(stops.map(([lat, lon], i) => [`s${i}`, { name: `Stop ${i}`, lat, lon }]))),
  };
}
const summary = (stops: LatLon[], routeId?: string) => {
  const a = artifact(stops, routeId);
  return summarizeArtifact(a.geojson, a.stopsJson, 'scat');
};

describe('wrongPlace (CIV-3282)', () => {
  it("flags Sarasota's center against Brevard's stops (#1982)", () => {
    const home = homeCheck(SARASOTA, BREVARD_STOPS);
    expect(home.insideExtent).toBe(false);
    expect(home.nearestKm).toBeGreaterThan(150);
    expect(wrongPlace(SARASOTA, home)).toMatch(/nearest stop is \d+ km/);
  });

  it("passes the agency's own stops", () => {
    expect(wrongPlace(SARASOTA, homeCheck(SARASOTA, SARASOTA_STOPS))).toBeNull();
  });

  it('passes a center in the middle of a network hundreds of km across (BC Ferries, Ontario Northland)', () => {
    // Ontario Northland: center 47.33,-81.01 between lines to Toronto, Cochrane and Moosonee; nearest stop ~90 km.
    const stops: LatLon[] = [[43.645, -79.38], [46.31, -79.46], [49.06, -81.02], [51.27, -80.64]];
    const home = homeCheck([47.326, -81.0102], stops);
    expect(home.nearestKm).toBeGreaterThan(HOME_MAX_KM);
    expect(home.insideExtent).toBe(true);
    expect(wrongPlace([47.326, -81.0102], home)).toBeNull();
  });

  it('passes a center just outside the stops within HOME_MAX_KM', () => {
    expect(wrongPlace([27.2, -82.7], homeCheck([27.2, -82.7], SARASOTA_STOPS))).toBeNull();
  });

  it('skips with no center or no stops', () => {
    expect(wrongPlace(null, homeCheck(SARASOTA, BREVARD_STOPS))).toBeNull();
    expect(wrongPlace(SARASOTA, homeCheck(SARASOTA, []))).toBeNull();
    expect(configCenter([0, 0])).toBeNull();
    expect(configCenter(undefined)).toBeNull();
    expect(configCenter([27.34, -82.53])).toEqual([27.34, -82.53]);
  });
});

describe('feedNameMismatch (CIV-3282)', () => {
  const breeze = configNames({ officialName: 'Breeze Transit', nameQualifier: 'Sarasota County', cities: ['Sarasota, Florida', 'North Port, Florida'] });

  it("flags Space Coast Area Transit's feed under Breeze Transit's config (#1982)", () => {
    expect(feedNameMismatch(breeze, ['Space Coast Area Transit'])).toMatch(/shares no word/);
  });

  it('matches on a distinguishing word, a city or an acronym', () => {
    expect(feedNameMismatch(breeze, ['Sarasota County Area Transit'])).toBeNull();
    expect(feedNameMismatch(configNames({ officialName: 'Edmonton Transit Service', commonName: 'ETS' }), ['ETS'])).toBeNull();
    expect(feedNameMismatch(configNames({ officialName: 'Bay Area Rapid Transit', commonName: 'BART' }), ['San Francisco Bay Area Rapid Transit District'])).toBeNull();
    expect(feedNameMismatch(configNames({ officialName: 'Société de transport de Montréal' }), ['STM'])).toBeNull();
  });

  it('does not match on generic words alone', () => {
    expect(feedNameMismatch(configNames({ officialName: 'Johnson City Transit' }), ['Washington County Transit'])).toMatch(/shares no word/);
  });

  it('skips when either side has no name', () => {
    expect(feedNameMismatch(breeze, [])).toBeNull();
    expect(feedNameMismatch([], ['Space Coast Area Transit'])).toBeNull();
  });
});

describe('sharedFeeds (CIV-3282)', () => {
  it('groups configs on one URL that take the same thing out of it (#621)', () => {
    const groups = sharedFeeds([
      { slug: 'portlandme', feedUrl: 'https://gtfs.gptd.cadavl.com/GPTD/GTFS/GTFS_GPTD.zip' },
      { slug: 'southportlandme', feedUrl: 'http://GTFS.gptd.cadavl.com/GPTD/GTFS/GTFS_GPTD.zip/' },
    ]);
    expect(groups).toEqual([{ feedUrl: 'gtfs.gptd.cadavl.com/GPTD/GTFS/GTFS_GPTD.zip', slugs: ['portlandme', 'southportlandme'] }]);
  });

  it('passes configs that split one feed by agency or mode', () => {
    expect(sharedFeeds([
      { slug: 'telluride', feedUrl: 'https://x.test/feed.zip', agencyId: '1' },
      { slug: 'mountain-village', feedUrl: 'https://x.test/feed.zip', agencyId: '2' },
      { slug: 'seattle-streetcar', feedUrl: 'https://y.test/feed.zip', routeTypes: [0] },
      { slug: 'king-county-metro', feedUrl: 'https://y.test/feed.zip' },
    ])).toEqual([]);
  });

  it('passes a shared feed whose copy is hidden', () => {
    const configs = [
      { slug: 'portlandme', feedUrl: 'https://x.test/feed.zip' },
      { slug: 'southportlandme', feedUrl: 'https://x.test/feed.zip', shows: 'mac' },
    ];
    expect(sharedFeeds(configs)).toHaveLength(1);
    expect(visibleSharedFeeds(configs)).toEqual([]);
  });

  it('keeps the query string, which picks the operator on 511-style APIs', () => {
    expect(normalizeFeedUrl('https://api.511.org/transit/datafeeds?operator_id=CE')).not.toBe(normalizeFeedUrl('https://api.511.org/transit/datafeeds?operator_id=SC'));
  });
});

describe('release diff gate: wrong-place and name-mismatch (CIV-3282)', () => {
  it("holds a refresh that puts Brevard's stops under Sarasota's slug (#1982)", () => {
    const flags = evaluateAgency({
      slug: 'scat', live: summary(SARASOTA_STOPS), next: summary(BREVARD_STOPS), allowMissingLive: true,
      home: { center: SARASOTA },
    }, [], TODAY);
    expect(names(flags)).toContain('scat:wrong-place:red');
  });

  it('holds a new agency whose first feed is somewhere else', () => {
    const flags = evaluateAgency({ slug: 'scat', live: null, next: summary(BREVARD_STOPS), allowMissingLive: true, home: { center: SARASOTA } }, [], TODAY);
    expect(names(flags)).toContain('scat:wrong-place:red');
  });

  it('only lists it when the live data is already there, so one bad center cannot stop a release', () => {
    const flags = evaluateAgency({
      slug: 'scat', live: summary(BREVARD_STOPS), next: summary(BREVARD_STOPS), allowMissingLive: true, home: { center: SARASOTA },
    }, [], TODAY);
    expect(names(flags)).toContain('scat:wrong-place:yellow');
    expect(names(flags)).not.toContain('scat:wrong-place:red');
  });

  it('passes the agency in its own place, and callers with no center', () => {
    const own = evaluateAgency({ slug: 'scat', live: summary(SARASOTA_STOPS), next: summary(SARASOTA_STOPS), allowMissingLive: true, home: { center: SARASOTA } }, [], TODAY);
    const noHome = evaluateAgency({ slug: 'scat', live: summary(SARASOTA_STOPS), next: summary(BREVARD_STOPS), allowMissingLive: true }, [], TODAY);
    expect(names(own).filter(n => n.includes('wrong-place'))).toEqual([]);
    expect(names(noHome).filter(n => n.includes('wrong-place'))).toEqual([]);
  });

  it("lists a feed agency_name that isn't the agency's as yellow", () => {
    const flags = evaluateAgency({
      slug: 'scat', live: summary(SARASOTA_STOPS), next: summary(SARASOTA_STOPS), allowMissingLive: true,
      home: { center: SARASOTA, names: ['Breeze Transit', 'Sarasota County'], feedAgencyNames: ['Space Coast Area Transit'] },
    }, [], TODAY);
    expect(names(flags)).toContain('scat:name-mismatch:yellow');
  });
});

describe('feedNameMismatch: run-together and camel-case names (CIV-3282 audit)', () => {
  it.each([
    [{ officialName: 'Sun Tran', nameQualifier: 'Tucson' }, 'SunTran'],
    [{ officialName: 'Saumur Agglobus' }, 'saumuragglobus'],
    [{ officialName: 'MetroWest Regional Transit Authority' }, 'MWRTA'],
    [{ officialName: 'Texarkana T-Line' }, 'T-Line'],
    [{ officialName: 'Prince George\'s County', commonName: 'The Bus' }, 'TheBus'],
  ])('%o matches %s', (config, feedName) => {
    expect(feedNameMismatch(configNames(config), [feedName])).toBeNull();
  });
});

describe('wrong-place reads route line ends too (CIV-3282 follow-up)', () => {
  it('passes a network whose stops index covers one corridor but whose lines reach the center (Ontario Northland)', () => {
    // Stops index: Toronto to North Bay only. Lines: also North Bay to Timmins and Cochrane to Moosonee.
    const stops: LatLon[] = [[43.645, -79.38], [46.31, -79.46]];
    const line = (from: LatLon, to: LatLon, id: string) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[from[1], from[0]], [to[1], to[0]]] }, properties: { routeId: id, day: 'Weekday' } });
    const geojson = JSON.stringify({ atlasSchemaVersion: 2, features: [
      line([43.645, -79.38], [46.31, -79.46], '101'),
      line([46.31, -79.46], [48.47, -81.33], '301'),
      line([49.06, -81.02], [51.27, -80.64], '95'),
    ] });
    const stopsJson = JSON.stringify(Object.fromEntries(stops.map(([lat, lon], i) => [`s${i}`, { name: `Stop ${i}`, lat, lon }])));
    const next = summarizeArtifact(geojson, stopsJson, 'ontario-northland');
    const center: LatLon = [47.326, -81.0102];
    expect(wrongPlace(center, homeCheck(center, stops))).not.toBeNull();
    expect(wrongPlace(center, homeCheck(center, next.placePoints ?? []))).toBeNull();
    const flags = evaluateAgency({ slug: 'ontario-northland', live: null, next, allowMissingLive: true, home: { center } }, [], TODAY);
    expect(names(flags).filter(n => n.includes('wrong-place'))).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildSearchRoutes, buildSearchStops, planSearchIndex, readReleaseAgencies, uploadSearchIndex, type SearchAgencyInput } from '../searchIndex';
import { indexedWords, queryStopKey, type SearchIndexFile, type SearchPageFile } from '../../shared/searchIndex';

const line = (props: Record<string, unknown>, coords: Array<[number, number]>) => ({
  properties: props,
  geometry: { type: 'LineString', coordinates: coords },
});

const muni: SearchAgencyInput = {
  slug: 'muni',
  routes: {
    features: [
      line({ routeId: '38', routeShortName: '38', routeLongName: 'Geary', routeType: 3, directionId: 0 }, [[-122.5, 37.78], [-122.4, 37.79]]),
      line({ routeId: '38', routeShortName: '38', routeLongName: 'Geary', routeType: 3, directionId: 1 }, [[-122.4, 37.79], [-122.5, 37.78]]),
      line({ routeId: '38R', routeShortName: '38R', routeLongName: 'Geary Rapid', routeType: 3 }, [[-122.5, 37.78], [-122.4, 37.79]]),
      { properties: { stopId: 's1', routeId: '38' }, geometry: { type: 'Point', coordinates: [-122.45, 37.78] } },
    ],
  },
  stops: {
    a: { name: 'Geary Blvd & Park Presidio', lat: 37.78, lon: -122.47 },
    b: { name: 'Geary Blvd & Park Presidio', lat: 37.7801, lon: -122.4701 },
    c: { name: 'Geary Blvd & Park Presidio', lat: 37.9, lon: -122.47 },
    d: { name: 'Église Saint-Pierre', lat: 37.7, lon: -122.4 },
  },
};

const ttc: SearchAgencyInput = {
  slug: 'ttc',
  routes: { features: [line({ routeId: '504', routeShortName: '504', routeLongName: 'King', routeType: 0 }, [[-79.4, 43.64], [-79.35, 43.65]])] },
  stops: { k: { name: 'King St West at Bathurst St', lat: 43.644, lon: -79.402 } },
};

describe('search index routes (CIV-1048)', () => {
  it('keeps one row per route name, at the centre of its extent, and skips stops', () => {
    const file = buildSearchRoutes([ttc, muni]);
    expect(file.agencies).toEqual(['muni', 'ttc']);
    expect(file.routes).toEqual([
      [0, '38', '38', 'Geary', 3, 37.785, -122.45],
      [0, '38R', '38R', 'Geary Rapid', 3, 37.785, -122.45],
      [1, '504', '504', 'King', 0, 43.645, -79.375],
    ]);
  });
});

describe('search index stops (CIV-1048)', () => {
  it('files each stop name under its uncommon words, one point per place', () => {
    const splits = buildSearchStops([muni, ttc]);
    expect([...splits.keys()].sort()).toEqual(['bat', 'egl', 'gea', 'kin', 'par', 'pie', 'pre', 'sai']);
    // Two copies 10 m apart share a point; the one 13 km away keeps its own.
    expect(splits.get('gea')).toEqual({ muni: [['Geary Blvd & Park Presidio', 'a', 37.78, -122.47, 'c', 37.9, -122.47]] });
    expect(splits.get('egl')).toEqual({ muni: [['Église Saint-Pierre', 'd', 37.7, -122.4]] });
  });

  it('divides a split that is too large by the next character', () => {
    const many: SearchAgencyInput = {
      slug: 'big',
      routes: { features: [] },
      stops: Object.fromEntries(['Park', 'Parkdale', 'Parkside Plaza', 'Parker'].map((name, i) => [String(i), { name, lat: i, lon: i }])),
    };
    const splits = buildSearchStops([many], 60);
    expect([...splits.keys()].sort()).toEqual(['park_', 'parkd', 'parke', 'parks', 'pla']);
    expect(splits.get('park_')).toEqual({ big: [['Park', '0', 0, 0]] });
  });

  it('reads the smallest split among the query words', () => {
    const sizes: Record<string, number> = { kin: 50, bat: 10, park_: 200, parkd: 5 };
    const sizeOf = (k: string) => sizes[k];
    expect(queryStopKey('King St West at Bathurst', sizeOf)).toBe('bat');
    expect(queryStopKey('king', sizeOf)).toBe('kin');
    expect(queryStopKey('park', sizeOf)).toBe('park_');
    expect(queryStopKey('parkda', sizeOf)).toBe('parkd');
    // "par" alone was divided and names no split; "st" is too short.
    expect(queryStopKey('par', sizeOf)).toBeNull();
    expect(queryStopKey('st', sizeOf)).toBeNull();
    expect(indexedWords('Union Station')).toEqual(['union']);
  });

  it('files a stop made only of common words under its whole folded name', () => {
    expect(indexedWords('North Station')).toEqual(['northstation']);
    expect(indexedWords('South Station')).toEqual(['southstation']);
    expect(indexedWords('Bay St')).toEqual(['bayst']);
    const mbta: SearchAgencyInput = {
      slug: 'mbta',
      routes: { features: [] },
      stops: {
        n: { name: 'North Station', lat: 42.36, lon: -71.06 },
        s: { name: 'South Station', lat: 42.35, lon: -71.05 },
      },
    };
    const splits = buildSearchStops([mbta]);
    expect(splits.get('nor')).toEqual({ mbta: [['North Station', 'n', 42.36, -71.06]] });
    expect(splits.get('sou')).toEqual({ mbta: [['South Station', 's', 42.35, -71.05]] });
    // The query side derives the same key, divided the same way when a split was divided.
    expect(queryStopKey('South Station', k => (splits.has(k) ? 1 : undefined))).toBe('sou');
    expect(queryStopKey('north station', k => (k === 'nort' ? 1 : undefined))).toBe('nort');
    // A fallback split too large divides by the folded name's next characters, as queryStopKey expects.
    const norths: SearchAgencyInput = {
      slug: 'mbta',
      routes: { features: [] },
      stops: {
        a: { name: 'North Station', lat: 1, lon: 1 },
        b: { name: 'North Ave', lat: 2, lon: 2 },
      },
    };
    const divided = buildSearchStops([norths], 10);
    expect([...divided.keys()].sort()).toEqual(['northa', 'norths']);
    expect(queryStopKey('North Ave', k => (divided.has(k) ? 1 : undefined))).toBe('northa');
  });
});

describe('search index upload (CIV-1048)', () => {
  it('uploads only the release files when nothing changed', async () => {
    const bucket = new Map<string, string>();
    const io = {
      listKeys: async (prefix: string) => [...bucket.keys()].filter(k => k.startsWith(prefix)),
      put: async (key: string, body: string) => { bucket.set(key, body); },
      runWithConcurrency: async <T>(tasks: Array<() => Promise<T>>) => { for (const t of tasks) await t(); },
    };
    const first = planSearchIndex([muni, ttc], 'atlas/releases/release-a');
    expect(await uploadSearchIndex(first.files, io)).toEqual({ uploaded: first.files.length, skipped: 0 });
    const second = planSearchIndex([muni, ttc], 'atlas/releases/release-b');
    expect(await uploadSearchIndex(second.files, io)).toEqual({ uploaded: 2, skipped: second.files.length - 2 });

    // The index names pages and splits that are in the bucket.
    const index = JSON.parse(bucket.get('atlas/releases/release-b/search/index.json')!) as SearchIndexFile;
    const page = JSON.parse(bucket.get(`atlas/search/pages/${index.pages.g}.json`)!) as SearchPageFile;
    expect(JSON.parse(bucket.get(`atlas/search/stops/${page.gea[0]}.json`)!)).toHaveProperty('muni');
    expect(bucket.has('atlas/releases/release-b/search/routes.json')).toBe(true);
  });
});

// The day-split files (CIV-5061) sit beside the whole agency file in a release folder; they are parts of the
// agency, never agencies of their own, so the index must not carry them (or their duplicated route rows).
describe('readReleaseAgencies', () => {
  it('leaves the day-split files out, keeping the whole agency file and its stops', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-search-'));
    try {
      const files = ['ttc.json', 'ttc-stops.json', 'ttc-day-shared.json', 'ttc-day-weekday.json', 'ttc-day-saturday.json', 'ttc-day-sunday.json', 'muni.json'];
      for (const name of files) writeFileSync(join(dir, name), JSON.stringify(name === 'ttc-stops.json' ? { a: { name: 'King St West', lat: 43.64, lon: -79.39 } } : { features: [] }));
      const agencies = readReleaseAgencies(dir);
      expect(agencies.map(a => a.slug)).toEqual(['muni', 'ttc']);
      expect(agencies.find(a => a.slug === 'ttc')!.stops).toEqual({ a: { name: 'King St West', lat: 43.64, lon: -79.39 } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

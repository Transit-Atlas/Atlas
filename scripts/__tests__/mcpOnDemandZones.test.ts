import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// on_demand_zones (CIV-2078): the map's zone wording, zones covering or near a place, beta marked, a zone in pieces once.
vi.mock('../../mcp/atlasData', () => {
  const hamilton = { slug: 'hamilton', name: 'Hamilton Street Railway' };
  return {
    publicAgencies: async () => [hamilton, { slug: 'ttc', name: 'Toronto Transit Commission' }],
    availableAgencies: async () => [hamilton],
    hasWordsAt: (text: string, q: string) => new RegExp(`(^|[^a-z0-9])${q.toLowerCase()}`).test(text.toLowerCase()),
    findAgency: async (q: string, list: Array<{ slug: string; name: string }>) => list.find(a => a.name.toLowerCase().includes(q.toLowerCase()) || a.slug === q) ?? null,
    noAgencyMatching: async (q: string) => new Error(`No agency matching "${q}"`),
    placeStops: async (_a: unknown, place: string) => ({
      stops: [],
      seeds: place === 'Many' ? Array.from({ length: 10 }, (_, i) => ({ name: `Many Stop ${i + 1}`, lat: 0.5, lon: 0.5 })) : place === 'Inside' ? [{ name: 'Inside Stop', lat: 0.5, lon: 0.5 }] : place === 'Near' ? [{ name: 'Near Stop', lat: 0.5, lon: 1.002 }] : place === 'Far' ? [{ name: 'Far Stop', lat: 0.5, lon: 2 }] : place === 'Keswick' ? [{ name: 'Keswick Stop', lat: 0.5, lon: 0.1 }] : [],
      corner: null,
    }),
  };
});

const square = (x: number) => [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]];
const files: Record<string, unknown> = {
  'manifest.json': { schemaVersion: 1, version: 'v1', generatedAt: '', indexKey: 'v/v1/index.json' },
  'v/v1/index.json': { schemaVersion: 1, version: 'v1', generatedAt: '', services: [{
    slug: 'hamilton', public: false, bbox: [0, 0, 1, 3], geometryKey: 'agencies/hamilton.json',
    area: { sourceUrl: 'https://example.test', sourceLabel: 'x', serviceName: 'Trans-Cab', bookingInfo: 'Call to book.',
      tripRules: 'Trips can start and end anywhere in the zone.',
      zoneMetadata: { East: { availability: { Weekday: [{ startHour: 6, endHour: 22 }], Saturday: [], Sunday: [] } } } },
  }] },
  'v/v1/agencies/hamilton.json': { slug: 'hamilton', features: [
    { type: 'Feature', properties: { areaName: 'East' }, geometry: { type: 'Polygon', coordinates: square(0) } },
    { type: 'Feature', properties: { areaName: 'East' }, geometry: { type: 'Polygon', coordinates: square(5) } },
  ] },
};

describe('on_demand_zones', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const call = async (args: Record<string, unknown>) => {
    const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
    useOnDemandBase('https://od.test', true);
    return onDemandHandlers.on_demand_zones(args) as Promise<Record<string, any>>;
  };

  // CIV-6396: a place matching more stop names than are listed counts the rest; one that fits says nothing more.
  it('counts the matched stop names past the eight listed', async () => {
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const many = await call({ agency: 'Hamilton', place: 'Many' });
    expect(many.matchedStops).toHaveLength(8);
    expect(many.matchedStopsMore).toBe(MCP_ANSWER_NOTES.matchedStopsMore(2));
    expect((await call({ agency: 'Hamilton', place: 'Inside' })).matchedStopsMore).toBeUndefined();
  });

  // Atlas-Internal#1401 (CIV-4504): a zone with virtual stops keeps both lines a rider needs, how pickups work and where trips
  // may go (King County Metro Flex, Tukwila). A model once left both out; the tool must keep giving them.
  it('gives a virtual-stops zone its pickup line and its trip rules together', async () => {
    const { onDemandPickupSentence } = await import('../../shared/noticeCopy');
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: Record<string, Record<string, unknown>> } }> };
    const east = index.services[0].area.zoneMetadata.East;
    east.pickup = { method: 'virtual-stops' };
    try {
      const zone = (await call({ agency: 'Hamilton' })).zones[0];
      expect(zone.pickup).toBe(onDemandPickupSentence({ pickup: { method: 'virtual-stops' } } as never, undefined));
      expect(zone.pickup).toMatch(/virtual stops, not door to door/);
      expect(zone.tripRules).toBe('Trips can start and end anywhere in the zone.');
    } finally {
      delete east.pickup;
    }
  });
  // #2344 (CIV-4973): a zone with a known last day gives the date (RTS On Demand's Brockport ends 2027-01-22).
  it('gives a zone’s last day when it has one', async () => {
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: Record<string, Record<string, unknown>> } }> };
    const east = index.services[0].area.zoneMetadata.East;
    east.validUntil = '2099-01-22';
    try {
      const r = await call({ agency: 'Hamilton' });
      expect(r.zones[0].lastDay).toBe('2099-01-22');
    } finally {
      delete east.validUntil;
    }
    expect((await call({ agency: 'Hamilton' })).zones[0]).not.toHaveProperty('lastDay');
  });
  // CIV-6317: the card says no last day when a later zone takes over all of this one, and the answer agrees.
  it('gives no last day when a later zone takes the whole zone over', async () => {
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: Record<string, Record<string, unknown>> } }> };
    const meta = index.services[0].area.zoneMetadata;
    const geometry = Object.entries(files).find(([k]) => k.startsWith('v/v1/') && k !== 'v/v1/index.json')![1] as { features: Array<{ properties: { areaName: string } }> };
    const pieces = geometry.features.filter(f => f.properties.areaName === 'East');
    const later = pieces.map(f => ({ ...f, properties: { ...f.properties, areaName: 'East, later' } }));
    meta.East.validUntil = '2099-01-22';
    meta['East, later'] = { ...meta.East, validUntil: undefined, validFrom: '2099-01-23' };
    try {
      geometry.features.push(later[0]);
      expect((await call({ agency: 'Hamilton' })).zones[0].lastDay).toBe('2099-01-22'); // one of its two pieces isn't covered
      geometry.features.push(later[1]);
      const zones = (await call({ agency: 'Hamilton' })).zones;
      expect(zones[0].zone).toBe('East');
      expect(zones[0]).not.toHaveProperty('lastDay');
      expect(zones.map((z: { zone: string }) => z.zone)).not.toContain('East, later');
    } finally {
      geometry.features.splice(-2);
      delete meta['East, later'];
      delete meta.East.validUntil;
    }
  });

  it('lists every zone once, in the map card’s words, marked as beta', async () => {
    const r = await call({ agency: 'Hamilton' });
    expect(r.beta).toMatch(/beta/i);
    expect(r.zones).toHaveLength(1);
    expect(r.zones[0]).toMatchObject({ zone: 'East', service: 'Trans-Cab', tripRules: 'Trips can start and end anywhere in the zone.' });
    // Ryan, 2026-11-24: no booking info. A release published before the removal still carries bookingInfo; the answer drops it.
    expect(r.zones[0]).not.toHaveProperty('booking');
    expect(JSON.stringify(r)).not.toContain('Call to book');
    // #2307: nor the agency's page, which is where riders book.
    expect(r).not.toHaveProperty('sourceUrl');
    expect(JSON.stringify(r)).not.toContain('https://example.test');
    expect(r.zones[0].serviceHours[0]).toMatch(/^Mon–Fri 6 AM–10 PM$/);
  });

  it('says which zones cover a place or come near it', async () => {
    expect((await call({ agency: 'Hamilton', place: 'Inside' })).zones[0]).toMatchObject({ zone: 'East', covers: true });
    const near = (await call({ agency: 'Hamilton', place: 'Near' })).zones[0];
    expect(near.covers).toBe(false);
    expect(near.metresAway).toBeGreaterThan(100);
    expect(near.metresAway).toBeLessThan(500);
    expect((await call({ agency: 'Hamilton', place: 'Far' })).zones).toEqual([]);
  });

  it('counts a zone named for the place, and the zones beside it, from either name (#2327)', async () => {
    const geometry = files['v/v1/agencies/hamilton.json'];
    files['v/v1/agencies/hamilton.json'] = { slug: 'hamilton', features: [
      { type: 'Feature', properties: { areaName: 'Keswick' }, geometry: { type: 'Polygon', coordinates: square(0) } },
      // About 330 m east of Keswick's zone, but over 500 m from its stop.
      { type: 'Feature', properties: { areaName: 'Ravine' }, geometry: { type: 'Polygon', coordinates: [[[1.003, 0], [2, 0], [2, 1], [1.003, 1], [1.003, 0]]] } },
    ] };
    try {
      const zones = (await call({ agency: 'Hamilton', place: 'Keswick' })).zones;
      expect(zones.map((z: { zone: string }) => z.zone)).toEqual(['Keswick', 'Ravine']);
      expect(zones[1].metresAway).toBeGreaterThan(300);
      expect(zones[1].metresAway).toBeLessThan(500);
    } finally {
      files['v/v1/agencies/hamilton.json'] = geometry;
    }
  });

  // CIV-4737 (M4): a place answer named one zone, and the assistant guessed at the other zones' weekend service.
  it('names the zones a place answer leaves out, with a note not to describe them', async () => {
    const geometry = files['v/v1/agencies/hamilton.json'];
    files['v/v1/agencies/hamilton.json'] = { slug: 'hamilton', features: [
      ...(geometry as { features: unknown[] }).features,
      { type: 'Feature', properties: { areaName: 'Far West' }, geometry: { type: 'Polygon', coordinates: [[[-9, 0], [-8, 0], [-8, 1], [-9, 1], [-9, 0]]] } },
    ] };
    try {
      const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
      const r = await call({ agency: 'Hamilton', place: 'Inside' });
      expect(r.zones.map((z: { zone: string }) => z.zone)).toEqual(['East']);
      expect(r.otherZones).toEqual(['Far West']);
      expect(r.otherZonesNote).toBe(MCP_ANSWER_NOTES.otherZonesNotListed(1));
      expect(await call({ agency: 'Hamilton' })).not.toHaveProperty('otherZones');
    } finally {
      files['v/v1/agencies/hamilton.json'] = geometry;
    }
  });

  it('says plainly when an agency has no zones', async () => {
    expect((await call({ agency: 'Toronto' })).note).toMatch(/no on-demand zones/);
  });

  it('hides beta-only services when told to read promoted ones only', async () => {
    const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
    useOnDemandBase('https://od.test', false);
    expect(((await onDemandHandlers.on_demand_zones({ agency: 'Hamilton' })) as { zones: unknown[] }).zones).toEqual([]);
  });

  // Asked by the service's own name, as list_agencies finds it. Hamilton's entry here has no agency object, as
  // Edmonton's "ETS On Demand" in the release has none (its agency has fixed routes, so the catalog finds it).
  it('finds a service by its own name, although its release entry has no agency object', async () => {
    const r = await call({ agency: 'Trans-Cab' });
    expect(r.agency).toBe('Hamilton Street Railway');
    expect(r.zones).toHaveLength(1);
    expect(r.zones[0]).toMatchObject({ zone: 'East', service: 'Trans-Cab' });
  });

  it('finds an on-demand-only service by its own name, not only its agency name or city', async () => {
    const index = files['v/v1/index.json'] as { services: unknown[] };
    index.services.push({
      slug: 'stat', public: true, bbox: [0, 0, 1, 1], geometryKey: 'agencies/stat.json',
      area: { sourceUrl: 'https://example.test', sourceLabel: 'x', serviceName: 'StAT On-Demand', zoneMetadata: { East: { availability: { Weekday: [{ startHour: 6, endHour: 22 }], Saturday: [], Sunday: [] } } } },
      agency: { slug: 'stat', name: 'St. Albert Transit (StAT)', cities: ['St. Albert, Alberta'] },
    });
    files['v/v1/agencies/stat.json'] = { slug: 'stat', features: [
      { type: 'Feature', properties: { areaName: 'East' }, geometry: { type: 'Polygon', coordinates: square(0) } },
    ] };
    try {
      const r = await call({ agency: 'StAT On-Demand' });
      expect(r.agency).toBe('St. Albert Transit (StAT)');
      expect(r.zones).toHaveLength(1);
      expect(r.zones[0]).toMatchObject({ zone: 'East', service: 'StAT On-Demand' });
    } finally {
      index.services.pop();
      delete files['v/v1/agencies/stat.json'];
    }
  });

  it('asks which service is meant when a service name matches several', async () => {
    const index = files['v/v1/index.json'] as { services: unknown[] };
    const svc = (slug: string, name: string) => ({
      slug, public: true, bbox: [0, 0, 1, 1], geometryKey: `agencies/${slug}.json`,
      area: { sourceUrl: 'https://example.test', sourceLabel: 'x', serviceName: 'Flex Ride' },
      agency: { slug, name, cities: ['Elsewhere, Alberta'] },
    });
    index.services.push(svc('alpha-flex', 'Alpha Transit'), svc('beta-flex', 'Beta Transit'));
    try {
      await expect(call({ agency: 'Flex Ride' })).rejects.toThrow('several agencies: Alpha Transit; Beta Transit');
    } finally {
      index.services.pop();
      index.services.pop();
    }
  });

  // A hyphen typed for a space, or the other way round, is still the service's own name: the release spells
  // Edmonton's "ETS On Demand" with a space and St. Albert's "StAT On-Demand" with a hyphen, and either flips.
  it('finds a service by its own name with a space for its hyphen ("Trans Cab" for "Trans-Cab")', async () => {
    const r = await call({ agency: 'Trans Cab' });
    expect(r.agency).toBe('Hamilton Street Railway');
    expect(r.zones[0]).toMatchObject({ zone: 'East', service: 'Trans-Cab' });
  });

  it('finds a service by its own name with a space for its hyphen ("StAT On Demand" for "StAT On-Demand")', async () => {
    const index = files['v/v1/index.json'] as { services: unknown[] };
    index.services.push({
      slug: 'stat', public: true, bbox: [0, 0, 1, 1], geometryKey: 'agencies/stat.json',
      area: { sourceUrl: 'https://example.test', sourceLabel: 'x', serviceName: 'StAT On-Demand', zoneMetadata: { East: { availability: { Weekday: [{ startHour: 6, endHour: 22 }], Saturday: [], Sunday: [] } } } },
      agency: { slug: 'stat', name: 'St. Albert Transit (StAT)', cities: ['St. Albert, Alberta'] },
    });
    files['v/v1/agencies/stat.json'] = { slug: 'stat', features: [
      { type: 'Feature', properties: { areaName: 'East' }, geometry: { type: 'Polygon', coordinates: square(0) } },
    ] };
    try {
      const r = await call({ agency: 'StAT On Demand' });
      expect(r.agency).toBe('St. Albert Transit (StAT)');
      expect(r.zones).toHaveLength(1);
      expect(r.zones[0]).toMatchObject({ zone: 'East', service: 'StAT On-Demand' });
    } finally {
      index.services.pop();
      delete files['v/v1/agencies/stat.json'];
    }
  });

  it('does not name a beta-only service by its own name on a server that does not serve beta', async () => {
    const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
    useOnDemandBase('https://od.test', false);
    await expect(onDemandHandlers.on_demand_zones({ agency: 'Trans-Cab' })).rejects.toThrow('No agency matching "Trans-Cab"');
  });
});

describe('on_demand_zones finds an on-demand-only agency by the city it serves (#2073)', () => {
  const svc = (slug: string, name: string, cities: string[], displayArea?: string) => ({ slug, geometryKey: '', area: {} as never, agency: { slug, name, cities, ...(displayArea ? { displayArea } : {}) } });
  it('"Twin Falls" finds Ride TFT; a city two agencies serve is asked about; no match is undefined', async () => {
    const { onDemandOnlyInPlace } = await import('../../mcp/onDemandTools');
    const services = [svc('ride-tft', 'Ride TFT', ['Twin Falls, Idaho'], 'Twin Falls'), svc('a', 'Alpha', ['Springfield, Ohio']), svc('b', 'Beta', ['Springfield, Ohio'])];
    expect(onDemandOnlyInPlace(services, 'Twin Falls')?.slug).toBe('ride-tft');
    expect(onDemandOnlyInPlace(services, 'twin')?.slug).toBe('ride-tft');
    expect(() => onDemandOnlyInPlace(services, 'Springfield')).toThrow('several agencies: Alpha; Beta');
    expect(onDemandOnlyInPlace(services, 'Boise')).toBeUndefined();
    expect(onDemandOnlyInPlace(services, 'falls')?.slug).toBe('ride-tft');
  });
});

// #2247 (CIV-4385): Edmonton's ~100 zones in one answer, several with no hours. Zones that read the same are one entry,
// the answer lists at most ON_DEMAND_ZONES_MAX entries, and a zone with no hours says Atlas has none.
describe('on_demand_zones with many zones (#2247)', () => {
  it('lists zones that read the same once, with all their names', async () => {
    const { groupedZones } = await import('../../mcp/onDemandTools');
    const same = { service: 'On Demand', serviceHours: ['Mon–Fri 5 AM–1 AM'] };
    const r = groupedZones([{ zone: 'A', ...same }, { zone: 'B', ...same }, { zone: 'C', service: 'On Demand', noHours: 'x' }]);
    expect(r.zoneCount).toBe(3);
    // CIV-6143 part 2: the service every entry shares is given once at the top.
    expect(r).toHaveProperty('service', 'On Demand');
    expect(r.zones).toEqual([{ zones: ['A', 'B'], serviceHours: same.serviceHours }, { zone: 'C', noHours: 'x' }]);
    expect(r).not.toHaveProperty('more');
  });

  // A holiday note every zone carries was repeated on each one (King County Metro Flex, seen by the MCP chat): it is
  // given once at the top. A note only some zones carry stays on those zones.
  it('gives a note every zone carries once at the top, and leaves a note some zones carry on those zones', async () => {
    const { groupedZones } = await import('../../mcp/onDemandTools');
    const note = 'Holidays follow Sunday hours.';
    const r = groupedZones([
      { zone: 'A', serviceHours: ['Mon–Fri 6 AM–10 PM'], hoursNote: note },
      { zone: 'B', serviceHours: ['Mon–Sat 6 AM–10 PM'], hoursNote: note },
      { zone: 'C', serviceHours: ['Daily 6 AM–10 PM'], hoursNote: note },
    ]);
    expect(r.hoursNote).toBe(note);
    expect(r.zones).toEqual([
      { zone: 'A', serviceHours: ['Mon–Fri 6 AM–10 PM'] },
      { zone: 'B', serviceHours: ['Mon–Sat 6 AM–10 PM'] },
      { zone: 'C', serviceHours: ['Daily 6 AM–10 PM'] },
    ]);
    const some = groupedZones([
      { zone: 'A', serviceHours: ['a'], hoursNote: note },
      { zone: 'B', serviceHours: ['b'], hoursNote: note },
      { zone: 'C', serviceHours: ['c'] },
    ]);
    expect(some).not.toHaveProperty('hoursNote');
    expect(some.zones.map(z => ('hoursNote' in z ? z.hoursNote : undefined))).toEqual([note, note, undefined]);
  });

  it('lists at most ON_DEMAND_ZONES_MAX entries and counts the zones left', async () => {
    const { groupedZones } = await import('../../mcp/onDemandTools');
    const { ON_DEMAND_ZONES_MAX } = await import('../../shared/rules/limits');
    const list = Array.from({ length: ON_DEMAND_ZONES_MAX + 5 }, (_, i) => ({ zone: `Z${i}`, serviceHours: [`${i}`] }));
    const r = groupedZones(list);
    expect(r.zones).toHaveLength(ON_DEMAND_ZONES_MAX);
    expect(r.more).toMatch(/^5 more zones/);
  });

  it('says Atlas has no hours for a zone the agency gives none for', async () => {
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: Record<string, unknown> } }> };
    const geo = files['v/v1/agencies/hamilton.json'] as { features: unknown[] };
    const saved = [JSON.stringify(index), JSON.stringify(geo)];
    geo.features.push({ type: 'Feature', properties: { areaName: 'West' }, geometry: { type: 'Polygon', coordinates: square(9) } });
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
    try {
      const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
      useOnDemandBase('https://od.test', true);
      const r = await onDemandHandlers.on_demand_zones({ agency: 'Hamilton' }) as { zones: Array<Record<string, unknown>> };
      const west = r.zones.find(z => z.zone === 'West')!;
      expect(west.noHours).toMatch(/Atlas has no hours for this zone/);
      expect(r.zones.find(z => z.zone === 'East')).not.toHaveProperty('noHours');
    } finally {
      vi.unstubAllGlobals();
      files['v/v1/index.json'] = JSON.parse(saved[0]);
      files['v/v1/agencies/hamilton.json'] = JSON.parse(saved[1]);
    }
  });

  it('gives the note the whole service carries once at the top, not on every zone', async () => {
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: Record<string, unknown> } }> };
    const geo = files['v/v1/agencies/hamilton.json'] as { features: unknown[] };
    const saved = [JSON.stringify(index), JSON.stringify(geo)];
    geo.features.push({ type: 'Feature', properties: { areaName: 'West' }, geometry: { type: 'Polygon', coordinates: square(9) } });
    (index.services[0].area as Record<string, unknown>).hoursNote = 'Holidays follow Sunday hours.';
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
    try {
      const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
      useOnDemandBase('https://od.test', true);
      const r = await onDemandHandlers.on_demand_zones({ agency: 'Hamilton' }) as { hoursNote?: string; hoursNoteNote?: string; zones: Array<Record<string, unknown>> };
      expect(r.hoursNote).toBe('Holidays follow Sunday hours.');
      expect(r.zones).toHaveLength(2);
      expect(r.zones.every(z => !('hoursNote' in z))).toBe(true);
      // The note's own explainer moves to the top with it.
      expect(r).toHaveProperty('hoursNoteNote');
      expect(r.zones.every(z => !('hoursNoteNote' in z))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      files['v/v1/index.json'] = JSON.parse(saved[0]);
      files['v/v1/agencies/hamilton.json'] = JSON.parse(saved[1]);
    }
  });
});

// #2240 (CIV-4378): Ride CK has no zone outline, only stops, and answered an empty list with no word why.
describe('on_demand_zones for a service with no zone outline (#2240)', () => {
  async function withGeometry(features: unknown[], stopFeatures: unknown[], place?: string) {
    const geo = files['v/v1/agencies/hamilton.json'] as Record<string, unknown>;
    const saved = JSON.stringify(geo);
    files['v/v1/agencies/hamilton.json'] = { slug: 'hamilton', features, stopFeatures };
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
    try {
      const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
      useOnDemandBase('https://od.test', true);
      return await onDemandHandlers.on_demand_zones({ agency: 'Hamilton', ...(place ? { place } : {}) }) as Record<string, any>;
    } finally {
      vi.unstubAllGlobals();
      files['v/v1/agencies/hamilton.json'] = JSON.parse(saved);
    }
  }

  it('drawn only as stops: the service entry, its stops counted, and why there is no zone', async () => {
    const stop = { type: 'Feature', properties: { stopId: 's1', stopName: 'Stop 1' }, geometry: { type: 'Point', coordinates: [0.5, 0.5] } };
    const r = await withGeometry([], [stop]);
    expect(r.zones).toHaveLength(1);
    expect(r.zones[0]).toMatchObject({ service: 'Trans-Cab' });
    expect(r.note).toMatch(/no zone outline/);
  });

  // #1400 (CIV-4499): Ride CK's stops each belong to an area, so the service as a whole counted none of them.
  it('drawn only as stops in named areas: each area is listed with its own stops counted', async () => {
    const at = (id: string, areaName?: string) => ({ type: 'Feature', properties: { stopId: id, stopName: id, ...(areaName ? { areaName } : {}) }, geometry: { type: 'Point', coordinates: [0.5, 0.5] } });
    const r = await withGeometry([], [at('a', 'East'), at('b', 'East'), at('c')]);
    expect(r.zones.map((z: { zone?: string }) => z.zone ?? null)).toEqual(['East', 'Trans-Cab']);
    expect(r.zones[0].pickup).toMatch(/\b2 stops\b/);
    expect(r.zones[1].pickup).toMatch(/\b1 stop\b/);
  });
  it('a place that names one of those areas gets that area alone', async () => {
    const at = (id: string, areaName?: string) => ({ type: 'Feature', properties: { stopId: id, stopName: id, ...(areaName ? { areaName } : {}) }, geometry: { type: 'Point', coordinates: [0.5, 0.5] } });
    const r = await withGeometry([], [at('a', 'East'), at('c')], 'east');
    expect(r.zones.map((z: { zone?: string }) => z.zone ?? null)).toEqual(['East']);
  });

  it('neither outline nor stops: says it is not on the map yet, in the map card\'s words', async () => {
    const { ON_DEMAND_NOT_MAPPED_NOTE } = await import('../../shared/noticeCopy');
    const r = await withGeometry([], []);
    expect(r.zones).toEqual([]);
    expect(r.note).toBe(ON_DEMAND_NOT_MAPPED_NOTE);
  });
});

// CIV-5488: a place outside a stops-only service listed every area, as if they served it.
describe('on_demand_zones for a place and a service drawn only as stops (CIV-5488)', () => {
  const at = (id: string, areaName: string, lon: number) => ({ type: 'Feature', properties: { stopId: id, stopName: id, areaName }, geometry: { type: 'Point', coordinates: [lon, 0.5] } });
  async function ask(place: string) {
    const geo = files['v/v1/agencies/hamilton.json'];
    const index = files['v/v1/index.json'] as { services: Array<{ area: { zoneMetadata: { East: unknown } } }> }, [service] = index.services, { East } = service.area.zoneMetadata;
    files['v/v1/index.json'] = { ...index, services: [{ ...service, area: { ...service.area, zoneMetadata: { East, West: East } } }] };
    files['v/v1/agencies/hamilton.json'] = { slug: 'hamilton', features: [], stopFeatures: [at('a', 'East', 0.5), at('b', 'West', 3)] };
    vi.stubGlobal('fetch', async (url: string) => {
      const key = url.replace('https://od.test/', '');
      return key in files ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 });
    });
    try {
      const { onDemandHandlers, useOnDemandBase } = await import('../../mcp/onDemandTools');
      useOnDemandBase('https://od.test', true);
      return await onDemandHandlers.on_demand_zones({ agency: 'Hamilton', place }) as Record<string, any>;
    } finally {
      vi.unstubAllGlobals();
      files['v/v1/agencies/hamilton.json'] = geo;
      files['v/v1/index.json'] = index;
    }
  }

  it('lists only the areas with a stop near the place, and names the rest', async () => {
    const r = await ask('Inside');
    expect(r.zones.map((z: { zone?: string }) => z.zone)).toEqual(['East']);
    expect(r.otherZones).toEqual(['West']);
  });

  it('lists no area for a place none of its stops is near', async () => {
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const r = await ask('Far');
    expect(r.zones).toEqual([]);
    expect(r.note).toBe(MCP_ANSWER_NOTES.noZoneNear('Hamilton Street Railway', 500));
  });

  it('says a place it cannot find was not used to narrow the list', async () => {
    const { MCP_ANSWER_NOTES } = await import('../../mcp/answerNotes');
    const r = await ask('Nowhere');
    // Areas with the same hours share one row.
    expect(r.zones.flatMap((z: { zone?: string; zones?: string[] }) => z.zones ?? [z.zone])).toEqual(['East', 'West']);
    expect(r.note).toContain(MCP_ANSWER_NOTES.noPlaceZones);
    expect(r.note).toContain(MCP_ANSWER_NOTES.zonesNotAtPlace('Hamilton Street Railway', 'Nowhere'));
  });
});

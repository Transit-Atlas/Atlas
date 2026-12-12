import { describe, expect, it } from 'vitest';
import { ON_DEMAND_PUBLIC } from '../../config';
import { isAgencyVisibleInBrowser } from '../../agencyVisibility';
import {
  BWG_ON_DEMAND_AGENCY,
  BWG_ON_DEMAND_SERVICE_AREA,
  CALEDON_ON_DEMAND_AGENCY,
  CALEDON_ON_DEMAND_SERVICE_AREAS,
  BRAMPTON_ON_DEMAND_AGENCY,
  BRAMPTON_ON_DEMAND_SERVICE_AREAS,
  GRT_ROUTE_79_SERVICE_AREAS,
  GRT_ROUTE_79_SERVICE_AREA,
  HAMILTON_MY_RIDE_SERVICE_AREA,
  C_TRAN_CURRENT_SERVICE_AREA,
  RTD_FLEXRIDE_SERVICE_AREA,
  CYRIDE_EASE_SERVICE_AREA,
  EDMONTON_ON_DEMAND_SERVICE_AREA,
  MUSKOKA_DRT_ON_DEMAND_AGENCY,
  ST_ALBERT_ON_DEMAND_AGENCY,
  LEAMINGTON_LT_GO_ON_DEMAND_AGENCY,
  METRO_MICRO_SERVICE_AREA,
  UTA_ON_DEMAND_SERVICE_AREA,
} from '../onDemandServiceAreas';
import * as Services from '../onDemandServiceAreas';
import { HSR_MY_RIDE_STOP_FEATURES } from '../hsrMyRideStops';
import { HAMILTON_TRANS_CAB_SERVICE_AREAS, HAMILTON_TRANS_CAB_TRANSFER_POINTS } from '../transCabServiceArea';
import { isOnDemandActive, isOnDemandStopShown, isOnDemandZoneShown, resolveOnDemandZone } from '../../onDemandAvailability';
import { onDemandPickupSentence } from '../../noticeCopy';

describe('BWG on-demand service area', () => {
  it('keeps the captured Argo polygon closed and non-trivial', () => {
    const ring = BWG_ON_DEMAND_SERVICE_AREA.geometry.coordinates[0];
    expect(ring.length).toBe(40);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(new Set(ring.slice(0, -1).map(point => point.join(','))).size).toBe(39);
  });

  it('retains agency and source metadata for the map overlay', () => {
    expect(BWG_ON_DEMAND_AGENCY.slug).toBe('bwg');
    expect(BWG_ON_DEMAND_AGENCY.onDemandOnly).toBe(true);
    expect(BWG_ON_DEMAND_AGENCY.onDemandServiceArea.sourceUrl).toBe(
      'https://www.rideargo.com/cities/bwg#scroll-offset',
    );
    expect(BWG_ON_DEMAND_SERVICE_AREA.properties?.serviceType).toBe('on-demand');
  });

  it('keeps Caledon as three closed service-area polygons', () => {
    expect(CALEDON_ON_DEMAND_AGENCY.slug).toBe('caledon');
    expect(CALEDON_ON_DEMAND_SERVICE_AREAS).toHaveLength(3);
    for (const area of CALEDON_ON_DEMAND_SERVICE_AREAS) {
      const ring = area.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
    }
  });

  it('keeps Brampton Downtown as a closed service-area polygon', () => {
    expect(BRAMPTON_ON_DEMAND_AGENCY.slug).toBe('brampton-argo');
    const ring = BRAMPTON_ON_DEMAND_SERVICE_AREAS[0].geometry.coordinates[0];
    expect(ring[0]).toEqual(ring.at(-1));
  });

  it('filters Argo services to their published operating windows', () => {
    expect(isOnDemandActive(BRAMPTON_ON_DEMAND_AGENCY.onDemandServiceArea.availability, 'Weekday', 'evening')).toBe(true);
    expect(isOnDemandActive(BRAMPTON_ON_DEMAND_AGENCY.onDemandServiceArea.availability, 'Weekday', 'late')).toBe(false);
    expect(isOnDemandActive(BRAMPTON_ON_DEMAND_AGENCY.onDemandServiceArea.availability, 'Weekday', 'overnight')).toBe(false);
    expect(isOnDemandActive(BRAMPTON_ON_DEMAND_AGENCY.onDemandServiceArea.availability, 'Saturday', 'midday')).toBe(false);
    expect(isOnDemandActive(CALEDON_ON_DEMAND_AGENCY.onDemandServiceArea.availability, 'Sunday', 'pmPeak')).toBe(true);
  });

  it('keeps the four GRT Route 79 submission polygons closed and labelled', () => {
    expect(GRT_ROUTE_79_SERVICE_AREAS).toHaveLength(4);
    expect(GRT_ROUTE_79_SERVICE_AREA.serviceName).toBe('Route 79 Breslau On-Demand');
    expect(GRT_ROUTE_79_SERVICE_AREA.tripRules).toBe('Trips can start and end anywhere in Breslau, or at the Kitchener connection points outside it.');
    for (const area of GRT_ROUTE_79_SERVICE_AREAS) {
      const ring = area.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
      expect(area.properties?.agencySlug).toBe('grt');
      expect(area.properties?.areaName).toBeTruthy();
    }
  });

  it('keeps Hamilton myRide stops and Trans-Cab boundaries as separate source-backed data', () => {
    expect(HAMILTON_TRANS_CAB_SERVICE_AREAS).toHaveLength(3);
    for (const area of HAMILTON_TRANS_CAB_SERVICE_AREAS) {
      expect(area.geometry.coordinates[0][0]).toEqual(area.geometry.coordinates[0].at(-1));
    }
    // All five transfer points on hamilton.ca's Trans-Cab page (#1451).
    expect(HAMILTON_TRANS_CAB_TRANSFER_POINTS).toHaveLength(5);
    expect(HAMILTON_MY_RIDE_SERVICE_AREA.features).toBe(HAMILTON_TRANS_CAB_SERVICE_AREAS);
    expect(HAMILTON_MY_RIDE_SERVICE_AREA.stopFeatures?.slice(0, 138)).toEqual(HSR_MY_RIDE_STOP_FEATURES);
    expect(HAMILTON_MY_RIDE_SERVICE_AREA.stopFeatures?.slice(138)).toEqual(HAMILTON_TRANS_CAB_TRANSFER_POINTS);
    expect(HSR_MY_RIDE_STOP_FEATURES).toHaveLength(138);
    expect(HSR_MY_RIDE_STOP_FEATURES.every(feature => feature.geometry.type === 'Point')).toBe(true);
  });

  it('keeps the published Metro micro Flex zones source-backed', () => {
    expect(METRO_MICRO_SERVICE_AREA.features).toHaveLength(4);
    expect(METRO_MICRO_SERVICE_AREA.sourceUrl).toBe('https://svc.metrotransit.org/mtgtfs/gtfs-flex.zip');
    const northMinneapolis = METRO_MICRO_SERVICE_AREA.zoneMetadata?.['North Minneapolis Area'];
    expect(northMinneapolis?.serviceHours).toBe('Weekdays: 5:30 AM–10:30 PM; Saturday: 7 AM–10:30 PM; Sunday: 7 AM–10:30 PM.');
    expect(isOnDemandActive(northMinneapolis?.availability, 'Weekday', 'amPeak')).toBe(true);
    expect(isOnDemandActive(northMinneapolis?.availability, 'Saturday', 'amPeak')).toBe(true);
    expect(isOnDemandActive(northMinneapolis?.availability, 'Sunday', 'overnight')).toBe(false);
    expect(METRO_MICRO_SERVICE_AREA.features.every(feature => feature.geometry.type === 'MultiPolygon' || feature.geometry.type === 'Polygon')).toBe(true);
  });

  it('finds hours for every Metro micro zone by its polygon name (CIV-32)', () => {
    const zones: Record<string, { serviceHours: string } | undefined> = METRO_MICRO_SERVICE_AREA.zoneMetadata;
    for (const feature of METRO_MICRO_SERVICE_AREA.features) {
      const areaName = (feature.properties as { areaName: string }).areaName;
      expect(zones[areaName]?.serviceHours, areaName).toBeTruthy();
    }
    expect(METRO_MICRO_SERVICE_AREA.zoneMetadata?.['Woodbury Area Zone']).toEqual(METRO_MICRO_SERVICE_AREA.zoneMetadata?.['Woodbury Area']);
    expect(METRO_MICRO_SERVICE_AREA.zoneMetadata?.['Blaine Area Zone']).toEqual(METRO_MICRO_SERVICE_AREA.zoneMetadata?.['Blaine Area']);
  });

  it('keeps The Current service areas and virtual stops source-backed', () => {
    expect(C_TRAN_CURRENT_SERVICE_AREA.features).toHaveLength(7);
    expect(C_TRAN_CURRENT_SERVICE_AREA.stopFeatures).toHaveLength(27);
    // Cites C-TRAN's service-area layer, never the Flex zip, which holds only C-VAN paratransit.
    expect(C_TRAN_CURRENT_SERVICE_AREA.sourceUrl).toContain('The_Current_Service_Areas/FeatureServer');
  });

  it('runs every zone on its published hours, and Port of Vancouver on weekdays only', () => {
    for (const feature of C_TRAN_CURRENT_SERVICE_AREA.features) {
      const areaName = (feature.properties as { areaName: string }).areaName;
      const zone = resolveOnDemandZone(C_TRAN_CURRENT_SERVICE_AREA, areaName);
      expect(isOnDemandActive(zone.availability, 'Weekday', 'midday'), areaName).toBe(true);
      expect(isOnDemandActive(zone.availability, 'Saturday', 'midday'), areaName).toBe(areaName !== 'Port of Vancouver');
    }
  });


});

describe('CyRide EASE on-demand service area', () => {
  it('keeps the agency-supplied EASE polygon closed and tied to City Hall', () => {
    expect(CYRIDE_EASE_SERVICE_AREA.features).toHaveLength(2);
    const ring = CYRIDE_EASE_SERVICE_AREA.features[0].geometry.coordinates[0];
    expect(ring).toHaveLength(13);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(CYRIDE_EASE_SERVICE_AREA.stopFeatures.map(stop => stop.properties?.stopId)).toEqual(['5102284']);
  });

  it('draws Moonlight Express across the Ames city limits as its own service on its published nights', () => {
    const moonlight = CYRIDE_EASE_SERVICE_AREA.features[1];
    expect(moonlight.properties?.areaName).toBe('Ames city limits');
    for (const ring of moonlight.geometry.coordinates) expect(ring[0]).toEqual(ring.at(-1));
    const zone = resolveOnDemandZone(CYRIDE_EASE_SERVICE_AREA, 'Ames city limits');
    expect(zone).toMatchObject({ serviceName: 'Moonlight Express', sameServiceAsParent: false });
    expect(isOnDemandActive(zone.availability, 'Saturday', 'late')).toBe(true);
    expect(isOnDemandActive(zone.availability, 'Saturday', 'midday')).toBe(false);
    expect(isOnDemandActive(zone.availability, 'Sunday', 'late')).toBe(false);
    // Weekday can't separate Friday from Monday-Thursday, so it stays unknown rather than claimed.
    expect(zone.availability?.Weekday).toBeUndefined();
    // School-year service: gone after the last night of the 2026-27 year.
    expect(isOnDemandZoneShown(CYRIDE_EASE_SERVICE_AREA, 'Ames city limits', 'Saturday', 'late', '2027-05-09')).toBe(true);
    expect(isOnDemandZoneShown(CYRIDE_EASE_SERVICE_AREA, 'Ames city limits', 'Saturday', 'late', '2027-05-10')).toBe(false);
  });

  it('only shows EASE during its weekday operating window', () => {
    expect(isOnDemandActive(CYRIDE_EASE_SERVICE_AREA.availability, 'Weekday', 'midday')).toBe(true);
    expect(isOnDemandActive(CYRIDE_EASE_SERVICE_AREA.availability, 'Weekday', 'overnight')).toBe(false);
    expect(isOnDemandActive(CYRIDE_EASE_SERVICE_AREA.availability, 'Saturday', 'midday')).toBe(false);
  });
});

describe('Muskoka District DRT on-demand service area', () => {
  it('keeps the District Phase 1.2 polygon closed', () => {
    expect(MUSKOKA_DRT_ON_DEMAND_AGENCY.onDemandOnly).toBe(true);
    const ring = MUSKOKA_DRT_ON_DEMAND_AGENCY.onDemandServiceArea.features[0].geometry.coordinates[0];
    expect(ring).toHaveLength(72);
    expect(ring[0]).toEqual(ring.at(-1));
  });

  it('only shows District DRT on weekdays 7 a.m.–7 p.m.', () => {
    const { availability } = MUSKOKA_DRT_ON_DEMAND_AGENCY.onDemandServiceArea;
    expect(isOnDemandActive(availability, 'Weekday', 'midday')).toBe(true);
    expect(isOnDemandActive(availability, 'Weekday', 'overnight')).toBe(false);
    expect(isOnDemandActive(availability, 'Saturday', 'midday')).toBe(false);
  });
});

describe('St. Albert on-demand service area', () => {
  it('keeps the agency Flex zone closed', () => {
    const ring = ST_ALBERT_ON_DEMAND_AGENCY.onDemandServiceArea.features[0].geometry.coordinates[0];
    expect(ring[0]).toEqual(ring.at(-1));
  });

  it('follows the Flex service windows: weekday evenings and Sunday daytime', () => {
    const { availability } = ST_ALBERT_ON_DEMAND_AGENCY.onDemandServiceArea;
    expect(isOnDemandActive(availability, 'Weekday', 'midday')).toBe(false);
    expect(isOnDemandActive(availability, 'Weekday', 'late')).toBe(true);
    expect(isOnDemandActive(availability, 'Sunday', 'midday')).toBe(true);
  });
});

describe('Leamington LT-Go on-demand stops', () => {
  it('keeps all 118 published stops and no inferred zone', () => {
    expect(LEAMINGTON_LT_GO_ON_DEMAND_AGENCY.onDemandServiceArea.features).toHaveLength(0);
    expect(LEAMINGTON_LT_GO_ON_DEMAND_AGENCY.onDemandServiceArea.stopFeatures).toHaveLength(118);
  });
});

describe('Hamilton on-demand services stay separate', () => {
  it('labels every shaded zone Trans-Cab only, never combined with myRide', () => {
    expect(HAMILTON_MY_RIDE_SERVICE_AREA.serviceName).toBe('myRide Waterdown On-Demand');
    for (const zone of HAMILTON_MY_RIDE_SERVICE_AREA.features) {
      const areaName = (zone.properties as { areaName: string }).areaName;
      expect(HAMILTON_MY_RIDE_SERVICE_AREA.zoneMetadata[areaName].serviceName).toBe('Trans-Cab');
    }
    const names = [HAMILTON_MY_RIDE_SERVICE_AREA.serviceName, ...Object.values(HAMILTON_MY_RIDE_SERVICE_AREA.zoneMetadata).map(zone => zone.serviceName)];
    expect(names.some(name => name.includes(' and '))).toBe(false);
  });
});

describe('UTA On Demand zones', () => {
  it('gives every zone polygon its own hours', () => {
    expect(UTA_ON_DEMAND_SERVICE_AREA.features).toHaveLength(9);
    expect(UTA_ON_DEMAND_SERVICE_AREA.zoneMetadata['North Utah County'].availability.Sunday).toEqual([]);
    for (const zone of UTA_ON_DEMAND_SERVICE_AREA.features) {
      const areaName = (zone.properties as { areaName: string }).areaName;
      expect(UTA_ON_DEMAND_SERVICE_AREA.zoneMetadata[areaName as keyof typeof UTA_ON_DEMAND_SERVICE_AREA.zoneMetadata].availability).toBeDefined();
    }
  });

  it('hides weekday-only zones on Sunday', () => {
    expect(isOnDemandActive(UTA_ON_DEMAND_SERVICE_AREA.zoneMetadata['Tooele County'].availability, 'Sunday', 'midday')).toBe(false);
    expect(isOnDemandActive(UTA_ON_DEMAND_SERVICE_AREA.zoneMetadata['Salt Lake City Westside'].availability, 'Sunday', 'midday')).toBe(true);
  });
});

describe('Edmonton On Demand areas', () => {
  it('keeps every area closed and only claims hours where the City publishes them', () => {
    expect(EDMONTON_ON_DEMAND_SERVICE_AREA.features.length).toBe(99);
    for (const area of EDMONTON_ON_DEMAND_SERVICE_AREA.features) {
      const ring = area.geometry.coordinates[0];
      expect(ring[0]).toEqual(ring.at(-1));
    }
    expect(EDMONTON_ON_DEMAND_SERVICE_AREA.zoneMetadata['Keswick'].availability?.Weekday).toEqual([]);
    for (const zone of ['Glenora East', 'Glenora West', '124 Street & 102 Avenue', '142 Street & Stony Plain Road']) {
      expect(EDMONTON_ON_DEMAND_SERVICE_AREA.zoneMetadata[zone].availability?.Weekday, zone).toEqual([{ startHour: 7, endHour: 19 }]);
      expect(EDMONTON_ON_DEMAND_SERVICE_AREA.zoneMetadata[zone].validUntil, zone).toBe('2026-12-31');
    }
    for (const hub of ['137 Ave & 156 ST', 'Lessard Rd & 57 Ave', '65 St and 106 Ave', 'Meadows Recreation Centre']) {
      expect(EDMONTON_ON_DEMAND_SERVICE_AREA.zoneMetadata[hub].availability, hub).toBeUndefined();
    }
  });
});

describe('Hamilton Trans-Cab hours and transfer points', () => {
  it('runs Trans-Cab zones on their published hours, including after midnight', () => {
    for (const zone of HAMILTON_TRANS_CAB_SERVICE_AREAS) {
      const areaName = (zone.properties as { areaName: string }).areaName;
      expect(isOnDemandZoneShown(HAMILTON_MY_RIDE_SERVICE_AREA, areaName, 'Saturday', 'midday')).toBe(true);
      expect(isOnDemandZoneShown(HAMILTON_MY_RIDE_SERVICE_AREA, areaName, 'Saturday', 'late')).toBe(true);
      expect(isOnDemandZoneShown(HAMILTON_MY_RIDE_SERVICE_AREA, areaName, 'Weekday', 'overnight')).toBe(false);
    }
  });

  it('ties each transfer point to the zone it serves and hides it with that zone', () => {
    expect(HAMILTON_TRANS_CAB_TRANSFER_POINTS.map(point => [point.properties?.stopName, point.properties?.areaName])).toEqual([
      ['Bell Manor Loop', 'Lower North Stoney Creek'],
      ['Garth Street and Rymal Road West', 'West Glanbrook'],
      ['Mountain Transit Centre', 'West Glanbrook'],
      ['HWY 8 and Jones Road', 'Lower East Stoney Creek'],
      ['Winona Crossing', 'Lower East Stoney Creek'],
    ]);
    expect(isOnDemandStopShown(HAMILTON_MY_RIDE_SERVICE_AREA, HAMILTON_TRANS_CAB_TRANSFER_POINTS[0].properties, 'Weekday', 'overnight')).toBe(false);
  });

  it('shows myRide stops on myRide hours, independent of Trans-Cab zones', () => {
    expect(isOnDemandStopShown(HAMILTON_MY_RIDE_SERVICE_AREA, HSR_MY_RIDE_STOP_FEATURES[0].properties, 'Weekday', 'late')).toBe(true);
    expect(isOnDemandStopShown(HAMILTON_MY_RIDE_SERVICE_AREA, HSR_MY_RIDE_STOP_FEATURES[0].properties, 'Weekday', 'overnight')).toBe(false);
  });
});

describe('GRT Route 79 connection areas', () => {
  it('keeps every Route 79 area on the weekday-only schedule', () => {
    for (const zone of GRT_ROUTE_79_SERVICE_AREAS) {
      const areaName = (zone.properties as { areaName: string }).areaName;
      expect(isOnDemandZoneShown(GRT_ROUTE_79_SERVICE_AREA, areaName, 'Saturday', 'midday')).toBe(false);
      expect(isOnDemandZoneShown(GRT_ROUTE_79_SERVICE_AREA, areaName, 'Weekday', 'amPeak')).toBe(true);
    }
  });

  it('labels only the Kitchener areas as connection points', () => {
    expect(onDemandPickupSentence(GRT_ROUTE_79_SERVICE_AREA, 'Route 204 iXpress Connection')).toBe('This area is a connection point.');
    expect(onDemandPickupSentence(GRT_ROUTE_79_SERVICE_AREA, 'GRT Breslau')).toBeNull();
  });
});

describe('on-demand pickup methods stated by agencies', () => {
  it('describes Muskoka as curb to curb, St. Albert as set stops, and Leamington by its drawn stops', () => {
    expect(onDemandPickupSentence(MUSKOKA_DRT_ON_DEMAND_AGENCY.onDemandServiceArea, undefined)).toContain('curb to curb');
    expect(onDemandPickupSentence(ST_ALBERT_ON_DEMAND_AGENCY.onDemandServiceArea, 'St. Albert')).not.toContain('shown on the map');
    expect(onDemandPickupSentence(LEAMINGTON_LT_GO_ON_DEMAND_AGENCY.onDemandServiceArea, undefined)).toBe('Pickups and drop-offs are at 118 set stops, shown on the map.');
  });

  it('keeps booking details out of the hours text, and holds no booking field', () => {
    for (const service of [CYRIDE_EASE_SERVICE_AREA, MUSKOKA_DRT_ON_DEMAND_AGENCY.onDemandServiceArea, LEAMINGTON_LT_GO_ON_DEMAND_AGENCY.onDemandServiceArea]) {
      expect(service.serviceHours).not.toMatch(/book|call/i);
      expect(service).not.toHaveProperty('bookingInfo');
    }
  });
});

describe('Hamilton pickup methods from hamilton.ca', () => {
  it('describes Trans-Cab trips as to or from a transfer point and myRide as set stops', () => {
    expect(onDemandPickupSentence(HAMILTON_MY_RIDE_SERVICE_AREA, 'West Glanbrook')).toBe("Every trip starts or ends at this zone’s transfer points, shown on the map.");
    expect(onDemandPickupSentence(HAMILTON_MY_RIDE_SERVICE_AREA, 'Lower East Stoney Creek')).toBe("Every trip starts or ends at this zone’s transfer points, shown on the map.");
    expect(onDemandPickupSentence(HAMILTON_MY_RIDE_SERVICE_AREA, 'Lower North Stoney Creek')).toBe("Every trip starts or ends at this zone’s transfer point, shown on the map.");
    expect(onDemandPickupSentence(HAMILTON_MY_RIDE_SERVICE_AREA, undefined)).toMatch(/^Pickups and drop-offs are at \d+ set stops, shown on the map\.$/);
  });
});

describe('on-demand data hygiene', () => {
  it('never draws placeholder zones', () => {
    expect(METRO_MICRO_SERVICE_AREA.features.some(zone => /placeholder/i.test(String((zone.properties as { areaName?: string } | null)?.areaName)))).toBe(false);
  });
});

describe('paratransit stays off the on-demand map', () => {
  it('attaches no eligibility-only paratransit service', async () => {
    const services = await import('../onDemandServiceAreas');
    const names = Object.values(services).flatMap(value => {
      const service = (value as { onDemandServiceArea?: { serviceName?: string }; serviceName?: string });
      return [service?.serviceName, service?.onDemandServiceArea?.serviceName];
    });
    expect(names.some(name => typeof name === 'string' && /paratransit/i.test(name))).toBe(false);
  });
});

describe('GTFS-Flex batch from agency feeds', () => {
  const batch = {
    'valley-metro-roanoke': [Services.VALLEY_METRO_METROFLX_SERVICE_AREA, ['area_1362']],
    gltc: [Services.GLTC_FLEX_SERVICE_AREA, ['area_1261']],
    'snoqualmie-valley': [Services.SNOQUALMIE_DOOR_TO_DOOR_SERVICE_AREA, ['area_486', 'area_1149']],
    rfta: [Services.ASPEN_DOWNTOWNER_SERVICE_AREA, ['area_294']],
    'durango-transit': [Services.DURANGO_MICROTRANSIT_SERVICE_AREA, ['area_274']],
    sam: [Services.SAM_RIDES_SERVICE_AREA, ['area_1279']],
    tillamook: [Services.TCTD_DIAL_A_RIDE_SERVICE_AREA, ['area_427']],
    'columbia-area-transit': [Services.CAT_DIAL_A_RIDE_SERVICE_AREA, ['1a']],
    'bay-transit': [Services.BAY_TRANSIT_EXPRESS_SERVICE_AREA, ['area_1054']],
    'all-points-transit': [Services.ALL_POINTS_DIAL_A_RIDE_SERVICE_AREA, ['area_746']],
  } as const;

  it('keeps only the public zone from each feed, never paratransit or deviation buffers', () => {
    for (const [slug, [service, ids]] of Object.entries(batch)) {
      // Zones from official map layers sit beside the feed's (RFTA Carbondale); the feed check is on feed zones.
      const feedFeatures = service.features.filter(feature => (feature.properties as { flexLocationId?: string }).flexLocationId);
      const props = feedFeatures.map(feature => feature.properties as { agencySlug: string; flexLocationId: string });
      expect(props.map(p => p.flexLocationId)).toEqual(ids);
      expect(props.every(p => p.agencySlug === slug)).toBe(true);
      expect(service.features.length - feedFeatures.length).toBe(slug === 'rfta' ? 1 : 0);
      for (const feature of feedFeatures) {
        const ring = feature.geometry.coordinates[0];
        expect(ring.length).toBeGreaterThan(20);
        expect(ring[0]).toEqual(ring.at(-1));
      }
    }
  });

  it('runs MetroFLX at night Monday–Saturday and in the daytime on Sunday', () => {
    const hours = Services.VALLEY_METRO_METROFLX_SERVICE_AREA.availability;
    expect(isOnDemandActive(hours, 'Saturday', 'late')).toBe(true);
    expect(isOnDemandActive(hours, 'Weekday', 'midday')).toBe(false);
    expect(isOnDemandActive(hours, 'Sunday', 'midday')).toBe(true);
    expect(isOnDemandActive(hours, 'Sunday', 'late')).toBe(false);
  });

  it('uses the agency page hours where the feed disagrees', () => {
    expect(isOnDemandActive(Services.GLTC_FLEX_SERVICE_AREA.availability, 'Sunday', 'midday')).toBe(false);
    expect(isOnDemandActive(Services.ASPEN_DOWNTOWNER_SERVICE_AREA.availability, 'Weekday', 'amPeak')).toBe(false);
    expect(isOnDemandActive(Services.ISLAND_TRANSIT_GO_SERVICE_AREA.availability, 'Saturday', 'midday')).toBe(false);
  });

  it('draws Island Transit GO! as its 47 published stops with no inferred zone', () => {
    expect(Services.ISLAND_TRANSIT_GO_SERVICE_AREA.features).toHaveLength(0);
    expect(Services.ISLAND_TRANSIT_GO_SERVICE_AREA.stopFeatures).toHaveLength(47);
    expect(onDemandPickupSentence(Services.ISLAND_TRANSIT_GO_SERVICE_AREA, undefined)).toContain('47 set stops');
  });
});

describe('on-demand public launch gate (CIV-23)', () => {
  const standalones = [
    Services.BWG_ON_DEMAND_AGENCY,
    Services.CALEDON_ON_DEMAND_AGENCY,
    Services.BRAMPTON_ON_DEMAND_AGENCY,
    Services.MUSKOKA_DRT_ON_DEMAND_AGENCY,
    Services.ST_ALBERT_ON_DEMAND_AGENCY,
    Services.LEAMINGTON_LT_GO_ON_DEMAND_AGENCY,
    Services.WINKLER_ON_DEMAND_AGENCY,
  ];

  it('keeps every standalone on-demand agency off the public site until launch', () => {
    for (const agency of standalones) {
      expect(isAgencyVisibleInBrowser(agency, { mode: 'public' }), agency.slug).toBe(ON_DEMAND_PUBLIC);
    }
  });

  it('shows every standalone on-demand agency on beta and preview', () => {
    for (const agency of standalones) {
      expect(isAgencyVisibleInBrowser(agency, { mode: 'beta' }), agency.slug).toBe(true);
      expect(isAgencyVisibleInBrowser(agency, { mode: 'preview' }), agency.slug).toBe(true);
    }
  });
});

describe('RTD FlexRide (CIV-951)', () => {
  it('draws the 13 zones from RTD’s layer, each with its own hours and source page', () => {
    const names = RTD_FLEXRIDE_SERVICE_AREA.features.map(f => (f.properties as { areaName: string }).areaName);
    expect(names).toHaveLength(13);
    expect(new Set(names).size).toBe(13);
    expect(Object.keys(RTD_FLEXRIDE_SERVICE_AREA.zoneMetadata).sort()).toEqual([...names].sort());
    for (const zone of Object.values(RTD_FLEXRIDE_SERVICE_AREA.zoneMetadata)) {
      expect(zone.availability?.Weekday?.length).toBe(1);
      expect(zone.hoursSource?.url).toMatch(/^https:\/\/www\.rtd-denver\.com\/routes-services\/other-services\/flexride\/flexride-service-areas\//);
    }
    // No pickup type: RTD's pages don't state one.
    expect('pickup' in RTD_FLEXRIDE_SERVICE_AREA).toBe(false);
  });
});

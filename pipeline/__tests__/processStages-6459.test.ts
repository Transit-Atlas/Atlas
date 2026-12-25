/**
 * CIV-6459 (Refactor everything, CIV-4858/CIV-5609): processGtfsBuffer calls the stop-station index, the slots' trip-start
 * edges and the row pass as named stages, and their work doesn't grow back inline.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applySlotTripStartEdges, stopStationIndex } from '../stopStations';
import type { GtfsData } from '../../types/gtfs';
import type { GeoJsonFeature } from '../geojson-types';

const core = readFileSync(new URL('../process-core.ts', import.meta.url), 'utf8');

describe('processGtfsBuffer runs these stages by name (CIV-6459)', () => {
  it('calls each stage once, in order, with none of their work inline', () => {
    const at = ['stopStationIndex(', 'applySlotTripStartEdges(', 'runStopRowPass('].map(s => core.indexOf(s));
    for (const i of at) expect(i).toBeGreaterThan(0);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const inline of ['buildStopsMeta(', 'parent_station', 'processStopRow(', 'computeTripStartFirst(', 'READ_ONLY_POOL_STOP_FIELDS']) {
      expect(core, inline).not.toContain(inline);
    }
  });

  it('the station index maps each child platform to its parent', () => {
    const gtfs = { stops: [
      { stop_id: 'P', stop_name: 'Station', stop_lat: '45', stop_lon: '-75' },
      { stop_id: 'C1', stop_name: 'Platform 1', stop_lat: '45', stop_lon: '-75', parent_station: 'P' },
    ], routes: [], trips: [], stop_times: [] } as unknown as GtfsData;
    const { childToParent } = stopStationIndex(gtfs);
    expect([...childToParent]).toEqual([['C1', 'P']]);
  });

  it('each slot reads its first and last trip start; a slot with no starts is left alone', () => {
    const a = { properties: {} } as GeoJsonFeature;
    const b = { properties: {} } as GeoJsonFeature;
    const slots = new Map([[a, { shortName: '1', dirId: '0', day: 'Weekday' }], [b, { shortName: '2', dirId: '0', day: 'Weekday' }]]);
    applySlotTripStartEdges(slots, new Map([['1::0::Weekday', [21600, 25200]]]), new Map());
    expect(a.properties.tripStartFirst).not.toBeUndefined();
    expect(a.properties.tripStartLast).not.toBeUndefined();
    expect(b.properties).toEqual({});
  });
});

import { describe, expect, it } from 'vitest';
import { borrowShapes, readBorrowedArchive } from '../borrowedShapes';
import type { GtfsData } from '../../types/gtfs';

// CIV-4194: PATH's own feed has no shapes.txt; it keeps the older feed's lines, trip by matching route and stops.
const st = (trip: string, stops: string[]) => stops.map((stop_id, i) => ({ trip_id: trip, stop_id, stop_sequence: String(i + 1), arrival_time: '08:00:00', departure_time: '08:00:00' }));
const feed = (trips: Array<{ id: string; route: string; stops: string[]; shape?: string }>, shapes: string[] = []) => ({
  trips: trips.map(t => ({ trip_id: t.id, route_id: t.route, service_id: 'wk', ...(t.shape ? { shape_id: t.shape } : {}) })),
  stopTimes: trips.flatMap(t => st(t.id, t.stops)),
  shapes: shapes.map(id => ({ id, points: [[40.7, -74], [40.75, -74.01]] as [number, number][] })),
  frequencies: [],
}) as unknown as GtfsData;

describe('borrowed route lines (CIV-4194)', () => {
  const older = feed([
    { id: 'o1', route: 'ATW', stops: ['JSQ', 'HOB', '33'], shape: 'JSQ_HOB_33' },
    { id: 'o2', route: 'ATW', stops: ['33', 'HOB', 'JSQ'], shape: '33_HOB_JSQ' },
    { id: 'o3', route: 'RED', stops: ['NWK', 'WTC'], shape: 'NWK_WTC' },
  ], ['JSQ_HOB_33', '33_HOB_JSQ', 'NWK_WTC', 'UNUSED']);

  it('gives each trip the line of the older trip with the same route and stops', () => {
    const now = feed([
      { id: 'n1', route: 'ATW', stops: ['JSQ', 'HOB', '33'] },
      { id: 'n2', route: 'ATW', stops: ['33', 'HOB', 'JSQ'] },
      { id: 'n3', route: 'RED', stops: ['NWK', 'WTC'] },
    ]);
    const r = borrowShapes(now, older);
    expect(r.matched).toBe(3);
    expect(r.droppedTrips).toEqual([]);
    expect(r.gtfs.trips.map(t => t.shape_id)).toEqual(['JSQ_HOB_33', '33_HOB_JSQ', 'NWK_WTC']);
    expect(r.gtfs.shapes.map(s => s.id).sort()).toEqual(['33_HOB_JSQ', 'JSQ_HOB_33', 'NWK_WTC']);
  });

  it('leaves out a trip whose stops match no older trip, and its stop times', () => {
    const now = feed([
      { id: 'n1', route: 'RED', stops: ['NWK', 'WTC'] },
      { id: 'n2', route: 'RED', stops: ['NWK', 'HAR', 'WTC'] },
      { id: 'n3', route: 'YEL', stops: ['NWK', 'WTC'] },
    ]);
    const r = borrowShapes(now, older);
    expect(r.droppedTrips).toEqual(['n2', 'n3']);
    expect(r.gtfs.stopTimes.every(s => s.trip_id === 'n1')).toBe(true);
  });

  it('reads an exact archive key, or a prefix naming exactly one zip', async () => {
    const bufs: Record<string, Buffer> = { 'gtfs/archive/path/20261114-abc.zip': Buffer.from('x') };
    const get = async (k: string) => bufs[k] ?? null;
    expect((await readBorrowedArchive('gtfs/archive/path/20261114-', get, async () => Object.keys(bufs))).key).toBe('gtfs/archive/path/20261114-abc.zip');
    await expect(readBorrowedArchive('gtfs/archive/path/20261114-', get, async () => [])).rejects.toThrow(/names 0 archived zips/);
    await expect(readBorrowedArchive('gtfs/archive/path/x.zip', get, async () => [])).rejects.toThrow(/not in the archive/);
  });
});

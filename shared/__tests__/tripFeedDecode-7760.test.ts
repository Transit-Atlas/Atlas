import { describe, expect, it } from 'vitest';
import GtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { decodeTripFeed } from '../tripFeedDecode';
import { joinLiveFeed } from '../liveJoin';
import { FEED_DECODE_OPTIONS } from '../rtFeed';

const { FeedMessage } = GtfsRealtimeBindings.transit_realtime;
const NOW = 1_798_700_000;
const general = (b: Uint8Array) => FeedMessage.toObject(FeedMessage.decode(b), FEED_DECODE_OPTIONS) as Record<string, any>;
const encode = (o: object) => new Uint8Array(FeedMessage.encode(FeedMessage.fromObject(o)).finish());
const all = () => true;

const stop = (stopId: string, t: number, delay?: number) => ({ stopSequence: 3, stopId, arrival: { time: t, uncertainty: 30, ...(delay != null ? { delay } : {}) }, departure: { time: t + 20 }, scheduleRelationship: 0 });
const feed = {
  header: { gtfsRealtimeVersion: '2.0', incrementality: 0, timestamp: NOW - 12 },
  entity: [
    { id: '1', tripUpdate: { trip: { tripId: 't1', routeId: '41', startDate: '20261231', directionId: 1 }, vehicle: { id: 'v1', label: 'Bus 1' }, timestamp: NOW - 15, stopTimeUpdate: [stop('s1', NOW - 600, -75), stop('s2', NOW + 60, -75), stop('s3', NOW + 300)] } },
    { id: '2', tripUpdate: { trip: { tripId: 't2', routeId: '41' }, vehicle: { id: 'v1' }, delay: -2_000_000, stopTimeUpdate: [stop('s2', NOW + 660), stop('s3', NOW + 900)] } },
    { id: '3', tripUpdate: { trip: { tripId: 't3', routeId: 'Québec–Lévis' }, vehicle: { id: 'véhicule' }, stopTimeUpdate: [{ stopId: 'arrêt 9', departure: { time: NOW + 30, delay: 0 } }, { stopSequence: 4 }] } },
    { id: '4', tripUpdate: { trip: { tripId: 't4', routeId: 'not kept' }, stopTimeUpdate: [stop('s2', NOW + 70)] } },
    { id: '5', tripUpdate: { trip: { routeId: '41' }, stopTimeUpdate: [stop('s2', NOW + 80)] } },
    { id: '6', tripUpdate: { trip: { tripId: 't6', routeId: '41' }, stopTimeUpdate: [] } },
    { id: '7', vehicle: { trip: { tripId: 't1' }, position: { latitude: 43.5, longitude: -79.5 } } },
    { id: '8', alert: { headerText: { translation: [{ text: 'Detour' }] } } },
  ],
};
const positions = { header: { timestamp: NOW - 5 }, entity: [['v1', 't1', '41'], ['véhicule', 'x', 'Québec–Lévis'], ['v9', 't4', 'not kept'], ['v6', 't6', '41']].map(([id, tripId, routeId]) => ({ vehicle: { trip: { tripId, routeId }, vehicle: { id }, position: { latitude: 43.5, longitude: -79.5 }, timestamp: NOW - 6 } })) };
const keep = (id: string) => id !== 'not kept';
const join = (trips: Record<string, any>) => joinLiveFeed(positions, trips, id => (keep(id) ? id : undefined), NOW);

describe('CIV-7760: the recorder reads a trip feed once, for only what the join uses', () => {
  it('gives the same recording as the general decoder', () => {
    const bytes = encode(feed), got = decodeTripFeed(bytes, keep)!;
    expect(got.header.timestamp).toBe(NOW - 12);
    expect(got.entity.map(e => e.tripUpdate.trip.tripId)).toEqual(['t1', 't2', 't3', 't6']);
    const want = join(general(bytes));
    expect(want.records).toHaveLength(3);
    expect(want.records[0]).toMatchObject({ delay: -75, stu: [['s2', NOW + 60, NOW + 80], ['s3', NOW + 300, NOW + 320]], stuV: [[['s2', NOW + 660, NOW + 680], ['s3', NOW + 900, NOW + 920]]] });
    expect(want.headways['41'].samples).toBe(2);
    expect(join(got)).toEqual(want);
  });

  it('gives each kept field exactly as the general decoder does', () => {
    const bytes = encode(feed);
    const fields = (f: Record<string, any>) => f.entity.filter((e: any) => e.tripUpdate?.trip.tripId && e.tripUpdate.trip.routeId).map(({ tripUpdate: u }: any) => [u.trip.tripId, u.trip.routeId, u.vehicle?.id, u.delay,
      (u.stopTimeUpdate ?? []).map((s: any) => [s.stopId, s.arrival?.time, s.arrival?.delay, s.departure?.time, s.departure?.delay])]);
    expect(fields(decodeTripFeed(bytes, all)!)).toEqual(fields(general(bytes)));
  });

  it('keeps a byte-order mark at the start of an id, as the general decoder does', () => {
    const id = '\ufefft1', bytes = encode({ header: { gtfsRealtimeVersion: '2.0' }, entity: [{ id: '1', tripUpdate: { trip: { tripId: id, routeId: '41' } } }] });
    expect(general(bytes).entity[0].tripUpdate.trip.tripId).toBe(id);
    expect(decodeTripFeed(bytes, all)!.entity[0].tripUpdate.trip.tripId).toBe(id);
  });

  it('reads a feed broken only in a stop of a trip it leaves out, which the general decoder turns down', () => {
    // The last stop's id says it is 100 bytes long, inside a stop of 3 bytes.
    const good = encode({ header: { gtfsRealtimeVersion: '2.0' }, entity: [{ id: '1', tripUpdate: { trip: { tripId: 't1', routeId: '41' } } }] });
    const trip = [10, 14, 10, 2, 116, 52, 42, 8, ...new TextEncoder().encode('not kept')], update = [...trip, 18, 3, 34, 100, 65];
    const entity = [10, 1, 50, 26, update.length, ...update], bytes = new Uint8Array([...good, 18, entity.length, ...entity]);
    expect(() => general(bytes)).toThrow();
    expect(decodeTripFeed(bytes, keep)!.entity.map(e => e.tripUpdate.trip.tripId)).toEqual(['t1']);
  });

  it('reads a time or delay of any size as the general decoder does', () => {
    for (const [time, delay] of [[0, 0], [127, 1], [128, -1], [2 ** 28, 2 ** 31 - 1], [2 ** 32 + 5, -(2 ** 31)], [2 ** 35 + 9, 60], [-1, 5], [-(2 ** 33), 5], [2 ** 52, 5]]) {
      const bytes = encode({ header: { gtfsRealtimeVersion: '2.0' }, entity: [{ id: '1', tripUpdate: { trip: { tripId: 't', routeId: 'r' }, stopTimeUpdate: [{ stopId: 's', arrival: { time, delay } }] } }] });
      expect(decodeTripFeed(bytes, all)!.entity[0].tripUpdate.stopTimeUpdate![0].arrival).toEqual({ time, delay });
      expect(general(bytes).entity[0].tripUpdate.stopTimeUpdate[0].arrival).toEqual({ time, delay });
    }
  });

  it('leaves a feed that breaks off anywhere to the general decoder', () => {
    const bytes = encode(feed);
    let whole = 0;
    for (let n = 0; n < bytes.length; n++) {
      const cut = bytes.slice(0, n), got = decodeTripFeed(cut, keep);
      if (!got) continue;
      whole++; // cut between two entities: still a whole feed
      expect(join(got)).toEqual(join(general(cut)));
    }
    expect(whole).toBe(feed.entity.length);
  });

  it('leaves a feed without a required field, or with one of another kind, to the general decoder', () => {
    const header = [10, 5, 10, 3, 50, 46, 48];
    expect(decodeTripFeed(new Uint8Array(header), all)).toEqual({ header: {}, entity: [] });
    for (const entity of [
      [18, 2, 26, 0], // no id, and an update with no trip
      [18, 5, 10, 1, 49, 26, 0], // an update with no trip
      [18, 9, 10, 1, 49, 26, 4, 10, 2, 8, 1], // a trip id that is a number
      [18, 3, 10, 1, 49, 19, 20], // a group
      [16, 1], // an entity that is a number
    ]) expect(decodeTripFeed(new Uint8Array([...header, ...entity]), all), entity.join(' ')).toBeNull();
    expect(decodeTripFeed(new Uint8Array([10, 0]), all)).toBeNull();
    expect(decodeTripFeed(new Uint8Array(), all)).toBeNull();
  });
});

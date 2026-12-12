import { describe, expect, it } from 'vitest';
import type { GtfsData } from '../../types/gtfs';
import { buildTimetable } from '../timetable';
import { watchedSpeedLegs, watchKeyForSlug } from '../watchedTripFlags';
import { decideRefreshSkipUnchanged } from '../refreshMeta';
import { mergeTimetables, shardFor, splitTimetable, tripsBetween, type Timetable } from '../../shared/timetable';
import { flaggedLegSentence, flaggedTripsWarning } from '../../mcp/tripTools';

// CIV-3557 (#2041): Athens Line 6 times JFS County Home to Columbus Rd - HRS, 4.2 km, at 1 minute. Trips that pass a leg
// the weekly feed watch names say the agency's time looks wrong in trip_time; the warning clears with the feed.
const all = { monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '1', sunday: '1' };
const st = (trip: string, stop: string, seq: number, time: string) => ({ trip_id: trip, stop_id: stop, stop_sequence: String(seq), arrival_time: time, departure_time: time });
// A to B is about 4.4 km (0.04° of latitude), C another 1.1 km.
const stops = [
  { stop_id: 'A', stop_name: 'Chauncey', stop_lat: '39.40', stop_lon: '-82.10' },
  { stop_id: 'B', stop_name: 'JFS County Home', stop_lat: '39.44', stop_lon: '-82.10' },
  { stop_id: 'C', stop_name: 'Columbus Rd - HRS', stop_lat: '39.48', stop_lon: '-82.10' },
  { stop_id: 'D', stop_name: 'Uptown', stop_lat: '39.49', stop_lon: '-82.10' },
];
const feed = (cToTime: string) => ({
  routes: [{ route_id: '7833', route_short_name: '6', route_type: '3' }, { route_id: 'other', route_short_name: '7', route_type: '3' }],
  trips: [
    { trip_id: 'bad', route_id: '7833', service_id: 's', trip_headsign: 'Uptown' },
    { trip_id: 'other', route_id: 'other', service_id: 's', trip_headsign: 'Uptown' },
  ],
  stops,
  stopTimes: [
    st('bad', 'A', 1, '10:00:00'), st('bad', 'B', 2, '10:10:00'), st('bad', 'C', 3, cToTime), st('bad', 'D', 4, '10:20:00'),
    // The same 1-minute leg on a route the watch doesn't list.
    st('other', 'A', 1, '11:00:00'), st('other', 'B', 2, '11:10:00'), st('other', 'C', 3, '11:11:00'), st('other', 'D', 4, '11:20:00'),
  ],
  calendar: [{ service_id: 's', ...all, start_date: '20260101', end_date: '20271231' }],
  calendarDates: [],
}) as unknown as GtfsData;
const watch = [{ id: 'athens-oh-line6-speed', check: { type: 'trip-flags', slug: 'athens-oh', rule: 'speed-too-fast', routes: ['7833'], maxKmh: 110 } }];

const runs = (t: Timetable, from: string, to: string) => {
  const { index, shards } = splitTimetable(t);
  return tripsBetween(index, p => shards[shardFor(index, p)].places[p], [from], [to], 'Weekday');
};

describe('trips over a leg the feed watch names (CIV-3557)', () => {
  const legs = watchedSpeedLegs(feed('10:11:00'), 'athens-oh', watch);

  it('reads the watched leg only, on the watched route and agency', () => {
    expect(legs).toEqual([{ tripId: 'bad', fromStopId: 'B', toStopId: 'C', minutes: 1, km: expect.closeTo(4.45, 1) }]);
    expect(watchedSpeedLegs(feed('10:11:00'), 'another-agency', watch)).toEqual([]);
  });

  it('marks the runs that pass the leg, not those that stop short of it or start after it', () => {
    const t = buildTimetable(feed('10:11:00'), undefined, legs);
    expect(t.flagged).toEqual([[0, 1, 2, 1, 4.4]]);
    expect(runs(t, 'B', 'C').map(r => [r.route, r.flagged ?? false])).toEqual([['6', true], ['7', false]]);
    expect(runs(t, 'A', 'D')[0].flagged).toBe(true);
    expect(runs(t, 'A', 'B')[0].flagged).toBeUndefined();
    expect(runs(t, 'C', 'D')[0].flagged).toBeUndefined();
  });

  it('clears once the agency fixes its time', () => {
    const fixed = feed('10:15:00');
    const t = buildTimetable(fixed, undefined, watchedSpeedLegs(fixed, 'athens-oh', watch));
    expect(t.flagged).toBeUndefined();
    expect(runs(t, 'B', 'C')[0].flagged).toBeUndefined();
  });

  it('keeps a supplemental feed\'s flagged legs on its own trips when timetables merge', () => {
    const main = buildTimetable(feed('10:15:00'));
    const extra = buildTimetable(feed('10:11:00'), undefined, legs);
    const merged = mergeTimetables(main, extra);
    expect(merged.flagged).toEqual([[main.trips.length, 1, 2, 1, 4.4]]);
  });

  it('trip_time gives Ryan\'s sentence word for word, with each flagged leg\'s minutes and km (2026-12-01)', () => {
    // His words: "This timetable allows 1 minute to travel 4.2 km, so it may be incorrect."
    expect(flaggedLegSentence({ minutes: 1, km: 4.2 })).toBe('This timetable allows 1 minute to travel 4.2 km, so it may be incorrect.');
    expect(flaggedLegSentence({ minutes: 2, km: 9 })).toBe('This timetable allows 2 minutes to travel 9.0 km, so it may be incorrect.');
    expect(flaggedTripsWarning([{}, {}])).toEqual({});
    // The run over the watched leg carries its minutes and km from the timetable; two trips over one leg give one sentence.
    const t = buildTimetable(feed('10:11:00'), undefined, legs);
    const r = runs(t, 'A', 'D');
    expect(r[0].flaggedLegs).toEqual([{ minutes: 1, km: 4.4 }]);
    expect(flaggedTripsWarning([...r, ...r])).toEqual({ warning: 'This timetable allows 1 minute to travel 4.4 km, so it may be incorrect.' });
  });
});

// #2127: a changed watch entry marks its agency for a rebuild on the next release, with the feed unchanged.
describe('watchKeyForSlug and the refresh skip (#2127)', () => {
  const entry = (over: Record<string, unknown> = {}, slug = 'athens-oh') => ({ id: `${slug}-speed`, check: { type: 'trip-flags', slug, rule: 'speed-too-fast', routes: ['7833'], maxKmh: 110, ...over } });
  const decide = (week: string | null, last: string | null) => decideRefreshSkipUnchanged({
    forceRefresh: false, hasSupplementals: false, feedExpired: false, peekedExpiry: '20271231', peekedVersion: null,
    lastFeedExpiry: '20271231', lastPeekedExpiry: '20271231', lastFeedVersion: null, serviceWeek: week, lastServiceWeek: last,
  }).skip;
  const week = (slug: string, entries: ReturnType<typeof entry>[]) => { const k = watchKeyForSlug(slug, entries); return k ? `base+w${k}` : 'base'; };

  it('is null for an agency with no speed entry, and for other check types', () => {
    expect(watchKeyForSlug('ttc', [entry()])).toBeNull();
    expect(watchKeyForSlug('athens-oh', [{ id: 'x', check: { type: 'feed-end-date', slug: 'athens-oh' } }])).toBeNull();
  });
  it('a new entry rebuilds its agency, then the next run skips again', () => {
    const recorded = week('athens-oh', []);
    expect(decide(week('athens-oh', [entry()]), recorded)).toBe(false);
    expect(decide(week('athens-oh', [entry()]), week('athens-oh', [entry()]))).toBe(true);
  });
  it('an edited or removed entry rebuilds its agency', () => {
    const recorded = week('athens-oh', [entry()]);
    expect(decide(week('athens-oh', [entry({ maxKmh: 90 })]), recorded)).toBe(false);
    expect(decide(week('athens-oh', [entry({ routes: ['7833', '1'] })]), recorded)).toBe(false);
    expect(decide(week('athens-oh', []), recorded)).toBe(false);
  });
  it('an entry for another agency leaves this one skipped', () => {
    const recorded = week('athens-oh', [entry()]);
    expect(decide(week('athens-oh', [entry(), entry({}, 'ttc')]), recorded)).toBe(true);
    expect(decide(week('ttc', [entry()]), 'base')).toBe(true);
  });
});

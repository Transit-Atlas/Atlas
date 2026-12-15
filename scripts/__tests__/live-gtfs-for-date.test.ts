import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveTripIds, matchShare, tripsTxtIds } from '../live/live-gtfs-for-date';

describe('live-gtfs-for-date guard', () => {
  it('collects trip ids from every route file of the date only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'live-gtfs-'));
    writeFileSync(join(dir, '504-2026-10-14.jsonl'), [JSON.stringify({ ts: 1, v: [['a', 't1', 0, 0, 1], ['b', 't2', 0, 0, 1]] }), JSON.stringify({ ts: 2, v: [] })].join('\n'));
    writeFileSync(join(dir, '511-2026-10-14.jsonl'), JSON.stringify({ ts: 1, v: [['c', 't3', 0, 0, 1], ['d', null, 0, 0, 1]] }));
    writeFileSync(join(dir, '504-2026-10-13.jsonl'), JSON.stringify({ ts: 1, v: [['a', 'old', 0, 0, 1]] }));
    expect([...archiveTripIds(dir, '2026-10-14')].sort()).toEqual(['t1', 't2', 't3']);
  });
  it('reads trip_id wherever the column is', () => {
    expect([...tripsTxtIds('route_id,service_id,trip_id,trip_headsign\n10,1,t2,"East, x"\n')]).toEqual(['t2']);
    expect([...tripsTxtIds('﻿trip_id,route_id\r\n"t1",10\r\n')]).toEqual(['t1']);
  });
  it('reads quoted commas and doubled quotes as the CSV says (CIV-5850)', () => {
    // A quoted field before trip_id must not shift it, and a quoted trip_id keeps its comma or quote.
    const text = 'trip_headsign,"trip_id",route_id\n"East, ""N"" x","t,1",10\n"West, y","t""q",10\n';
    expect([...tripsTxtIds(text)].sort()).toEqual(['t"q', 't,1']);
    expect(tripsTxtIds('trip_id,route_id\n').size).toBe(0);
    expect(() => tripsTxtIds('route_id\n10\n')).toThrow('trips.txt has no trip_id column');
    expect(() => tripsTxtIds('route_id\n')).toThrow('trips.txt has no trip_id column');
  });
  it('leaves the MBTA\'s extra-trip and non-revenue ids out, so an -OL id never matches its base trip (CIV-4059)', async () => {
    const { loadLiveAgencyConfig } = await import('../live/live-agency-config');
    const re = loadLiveAgencyConfig('mbta').unscheduledTripId;
    for (const id of ['78611595-OL', '78611595-OL1', '78612196-OL2', 'ADDED-1585103711', 'NONREV-1585103712']) expect(re?.test(id), id).toBe(true);
    expect(re?.test('78611595')).toBe(false);
    const dir = mkdtempSync(join(tmpdir(), 'live-gtfs-'));
    writeFileSync(join(dir, '39-2026-12-04.jsonl'), JSON.stringify({ ts: 1, v: [['a', '78611595', 0, 0, 1], ['b', '78611595-OL1', 0, 0, 1], ['c', '78611595-OL', 0, 0, 1]] }));
    const live = archiveTripIds(dir, '2026-12-04', re);
    expect([...live]).toEqual(['78611595']);
    // Exact lookup only: the base trip in the timetable never stands in for its -OL extra.
    expect(matchShare(new Set(['78611595-OL1']), new Set(['78611595'])).matched).toBe(0);
  });
  it('gives the share of live ids found in the timetable', () => {
    expect(matchShare(new Set(['a', 'b', 'c', 'd']), new Set(['a', 'b', 'c']))).toEqual({ matched: 3, total: 4, share: 0.75 });
  });
});

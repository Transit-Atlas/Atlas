/** Atlas-Internal#2126: a 504 bound for Broadview, seen only on the part both branches share, was matched to the Distillery trips, so its next stop gave no skipped-stop count. */
import { describe, expect, it } from 'vitest';
import { routeNow, type NowStop } from '../liveNow';

const stop = (id: string, i: number, lon = -79.4): NowStop => ({ stopId: id, name: id, lat: 43.64 + i * 0.0036, lon, scheduledGapMin: 5 });
const trunk = Array.from({ length: 7 }, (_, i) => stop(`T${i}`, i));
const distillery = [...trunk, stop('D7', 7, -79.41)];
const broadview = [...trunk, stop('B7', 7), stop('B8', 8)];
const NOW = 1_796_230_800;
const snapshots = Array.from({ length: 7 }, (_, i) => ({ capturedAt: NOW - 360 + i * 60, vehicles: [{ id: 'v1', r: '504', tripId: 't1', d: 0, lat: 43.64 + i * 0.0036, lon: -79.4, t: NOW - 360 + i * 60 }] }));
const lastOf = (nextStop: string) => routeNow({ snapshots, routeIds: ['504'], directions: [{ directionId: 0, label: 'East', patterns: [distillery, broadview] }], nowSec: NOW, nextStopOf: () => nextStop }).directions[0].lastPassedNow[0];

describe('route_now: a next stop on another branch', () => {
  it('counts the stops between along the branch that has both', () => {
    const last = lastOf('B8');
    expect(last.stop).toMatch(/^T/);
    expect(last.stopsNotSeenPassed).toBe(8 - Number(last.stop!.slice(1)) - 1);
  });
  it('gives no count for a stop no pattern of that direction has', () => expect(lastOf('Elsewhere').stopsNotSeenPassed).toBeUndefined());
});

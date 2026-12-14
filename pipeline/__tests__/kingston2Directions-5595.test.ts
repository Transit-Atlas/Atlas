/**
 * Transit-Atlas/Atlas-Internal#1729 (CIV-5595): Kingston 2 (no direction_id) fell back to the shape-id guess, which put its
 * weekday 11:54 PM Guthrie / Joyce to Bus Terminal trip (shape 2303) in direction 0, the Division Street way. The order
 * read placed the late Bus Terminal trips in direction 0 by their headsign, "B - Bus Terminal", the 4:42 AM trip's, which
 * runs to the Bus Terminal from the other end; the stops then placed them in direction 1 and the read gave up. Names now
 * place a pattern only once the stops can place no more. The fixture is the current feed's route 2 revenue patterns.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inferDirectionsFromStopOrder } from '../synthesize-directions';

type Pattern = { headsign: string; shape: string; firstDeparture: string; trips: number; stops: string[] };
const { patterns } = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/kingston-2-patterns-5595.json'), 'utf8')) as { patterns: Pattern[] };
const trips = patterns.flatMap((p, i) => Array.from({ length: p.trips }, (_, k) => ({ trip_id: `${i}-${k}`, trip_headsign: p.headsign })));
const stops = new Map(patterns.flatMap((p, i) => Array.from({ length: p.trips }, (_, k) => [`${i}-${k}`, p.stops] as const)));
const dirOf = (m: Map<string, string>, shape: string, first: string) => m.get(`${patterns.findIndex(p => p.shape === shape && p.firstDeparture === first)}-0`);

describe('Kingston 2 weekday: directions read from stop order (#1729)', () => {
  const read = inferDirectionsFromStopOrder(trips, stops);

  it('reads every trip, not the shape guess', () => {
    expect(read).not.toBeNull();
    expect(read!.size).toBe(trips.length);
  });

  it('puts the late Guthrie / Joyce to Bus Terminal trips opposite Division Street, the 4:42 AM trip with it', () => {
    const division = dirOf(read!, '2123', '19:03:00');
    expect(dirOf(read!, '2305', '23:54:00')).not.toBe(division);
    expect(dirOf(read!, '2312', '18:29:00')).not.toBe(division);
    expect(dirOf(read!, '2127', '04:42:00')).toBe(division);
  });
});

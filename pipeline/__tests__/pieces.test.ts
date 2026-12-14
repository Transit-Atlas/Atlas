import { describe, expect, it } from 'vitest';
import { PIECE_PARAMS, PIECE_READING_PERIODS, patternPools, trunkLongEnough } from '../pieces';
import { computeStopSharers } from '../stopPools';
import type { SharedStretchPattern } from '../sharedStretch';

// CIV-1959 commit 1: a pure refactor. The wrapper answers exactly what the existing logic answered.

const seq = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `s${from + i}`);
const stopsById = new Map(seq(0, 30).map((id, i) => [id, { lat: 43.6 + i * 0.003, lon: -79.4 }] as const));
const pattern = (memberKey: string, headsigns: string[], stopOrder: string[]): SharedStretchPattern => ({ memberKey, routeId: 'r', headsigns, stopOrder });

describe('pieces', () => {
  it('keeps the minimums at 5 stops and 1 km', () => {
    expect(PIECE_PARAMS.minStops).toBe(5);
    expect(PIECE_PARAMS.minKm).toBe(1);
    expect(PIECE_PARAMS.convergingMinSharedStops).toBe(5);
  });

  it('patternPools is computeStopSharers, and pools stay asymmetric', () => {
    const a = pattern('A', ['Downtown'], seq(0, 2));
    const b = pattern('B', ['Downtown'], [...seq(0, 2), 's3']);
    const pools = patternPools([a, b], stopsById, new Map());
    expect(pools).toEqual(computeStopSharers([a, b], stopsById, new Map()));
    expect([...(pools.get('B')?.get('s1') ?? [])]).toEqual(['A']);
    expect(pools.get('B')?.get('s3')?.size ?? 0).toBe(0);
    expect(pools.get('A')?.get('s3')?.size ?? 0).toBe(0);
  });

  it('trunkLongEnough needs both 5 stops and 1 km', () => {
    expect(trunkLongEnough({ stops: seq(0, 4), lengthKm: 1 })).toBe(true);
    expect(trunkLongEnough({ stops: seq(0, 3), lengthKm: 5 })).toBe(false);
    expect(trunkLongEnough({ stops: seq(0, 9), lengthKm: 0.9 })).toBe(false);
  });
});

// CIV-5608: built from DAYTIME_PERIOD_KEYS now; the same five periods in the same order (overnight stays on the night verdict).
describe('PIECE_READING_PERIODS', () => {
  it('is the four daytime periods then late', () => {
    expect(PIECE_READING_PERIODS).toEqual(['amPeak', 'midday', 'pmPeak', 'evening', 'late']);
  });
});

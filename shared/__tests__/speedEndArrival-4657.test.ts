/**
 * CIV-4657 (accuracy first): a stretch ends when the vehicle arrives at its last stop. Where it stood at that stop (STA's
 * Plaza Bay 3: a 9 min timed hold) its positions sat short of the stop's point until it left, so the crossing came at
 * departure and the hold read as slow running. The stretch now ends where it began standing at that stop.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arrivedAt, speedTraversals } from '../liveSpeed';
import type { Pattern } from '../segmentDelay';

const shape = { pts: [[0, 0], [0, 0.03]] as [number, number][], cum: [0, 3000], total: 3000 };
const pattern: Pattern = { id: 'p', directionId: 0, shape: shape as never, stops: [0, 150, 300, 450, 900, 1000, 1600, 1700].map((along, i) => ({ stopId: `s${i}`, along })) };
const stretch = { fromStopId: 's0', toStopId: 's4', directionId: 0, metres: 875 };

describe('a stretch ends at arrival, not after a wait at its last stop (CIV-4657)', () => {
  it('a 4 min hold 20 m short of the stop is not counted', () => {
    // 5 m/s, then standing at 880-885 m from t=180 to t=420 (the stop is at 900 m), then on.
    const along = [0, 300, 600, 880, 885, 885, 885, 885, 1185, 1485];
    const projected = along.map((a, i) => ({ t: i * 60, along: a, perpM: 5 }));
    const [t] = speedTraversals(projected, pattern, [stretch], '2026-12-10', 25, null);
    expect(t).toMatchObject({ key: '0|s0|s4', departT: 5, sec: 175, waitLeftOutSec: 243 });
  });

  it('a run that does not stand at the last stop is measured to the crossing, as before', () => {
    const projected = Array.from({ length: 8 }, (_, i) => ({ t: i * 60, along: i * 300, perpM: 5 }));
    const [t] = speedTraversals(projected, pattern, [stretch], '2026-12-10', 25, null);
    expect(t).toMatchObject({ departT: 5, sec: 175 });
    expect(t.waitLeftOutSec).toBeUndefined();
  });

  it('only a spell at that stop, starting inside the traversal, moves the end', () => {
    const spells = [{ stopId: 's4', start: 180, end: 420 }, { stopId: 's3', start: 100, end: 300 }];
    expect(arrivedAt(spells, 's4', 5, 423)).toBe(180);
    expect(arrivedAt(spells, 's4', 200, 423)).toBe(423);
    expect(arrivedAt(spells, 's5', 5, 423)).toBe(423);
  });

  it('speedTraversals ends each stretch through arrivedAt', () => {
    const src = readFileSync(join(import.meta.dirname, '../liveSpeed.ts'), 'utf8');
    expect(src).toContain('const b = arrivedAt(standing, s.toStopId, a, crossed);');
    expect(src).toContain('const standing = detectHolds(projected, pattern);');
  });
});

describe('a timed hold at a stop inside a stretch is left out, ordinary dwell is not (CIV-4657, STA route 36 at Garland @ Regal)', () => {
  const long = { fromStopId: 's0', toStopId: 's6', directionId: 0, metres: 1575 };
  // 5 m/s to 900 m (stop s4), standing there from t=180 to t=480, then on at 5 m/s.
  const along = [0, 300, 600, 900, 902, 902, 902, 902, 902, 1202, 1502, 1802];
  const projected = along.map((a, i) => ({ t: i * 60, along: a, perpM: 5 }));
  it('leaves out the standing spell where the timetable holds the run', () => {
    const [held] = speedTraversals(projected, pattern, [long], '2026-12-10', 25, null, null, new Set(['s4']));
    const [plain] = speedTraversals(projected, pattern, [long], '2026-12-10', 25, null, null);
    expect(plain.sec - held.sec).toBe(300);
    expect(held.waitLeftOutSec).toBe(300);
    expect(plain.waitLeftOutSec).toBeUndefined();
  });
});

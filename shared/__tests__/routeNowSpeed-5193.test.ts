import { describe, expect, it } from 'vitest';
import { placeOnLine, type LineModel } from '../liveCore';
import { lonLatPoint, metresBetween, projectOntoSegment } from '../geoDistance';
import { snapshotMemo, snapshotsBetween, type LiveStore } from '../liveSource';
import { liveSlotKey } from '../liveSlots';
import { LIVE_SNAPSHOT_V2_SCHEMA_VERSION } from '../liveContract';

// CIV-5193: route_now on TTC took 6-40 s on the hosted Worker. Every call re-read and parsed the half hour's 60
// network-wide snapshots, and placeOnLine measured every piece of the line for every reading.

/** placeOnLine as it was: every piece projected, lengths worked out each time. The faster one must agree exactly. */
function placeOnLineBefore(line: LineModel, lonLat: [number, number], maxM: number) {
  let best: { segIndex: number; frac: number; distM: number } | null = null;
  const dist = (a: readonly number[], b: readonly number[]) => metresBetween(lonLatPoint(a), lonLatPoint(b));
  line.segments.forEach((seg, segIndex) => {
    const c = seg.coordinates;
    if (c.length < 2) return;
    const lens: number[] = [];
    let total = 0;
    for (let i = 1; i < c.length; i++) { const d = dist(c[i - 1], c[i]); lens.push(d); total += d; }
    let run = 0;
    for (let i = 1; i < c.length; i++) {
      const { t, offM: d } = projectOntoSegment(lonLatPoint(lonLat), c[i - 1], c[i]);
      if (!best || d < best.distM) best = { segIndex, frac: total > 0 ? (run + lens[i - 1] * t) / total : 0, distM: d };
      run += lens[i - 1];
    }
  });
  return best && (best as { distM: number }).distM <= maxM ? best : null;
}

// A winding line of 8 segments, 60 pieces each, around Toronto; a seeded walk so the test is the same every run.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const line = { directionId: 0, stops: [], sharedStreet: null, segments: Array.from({ length: 8 }, (_, s) => ({ coordinates: Array.from({ length: 60 }, (_, i) => [-79.4 + s * 0.01 + i * 0.0002, 43.65 + Math.sin((s * 60 + i) / 9) * 0.003]) })) } as unknown as LineModel;
const points: [number, number][] = Array.from({ length: 3000 }, () => [-79.41 + rand() * 0.1, 43.64 + rand() * 0.02]);

describe('route_now is quicker, with the same answers (CIV-5193)', () => {
  it('places every reading exactly where the old placeOnLine did, near the line and far from it', () => {
    for (const maxM of [150, Infinity]) for (const p of points) expect(placeOnLine(line, p, maxM)).toEqual(placeOnLineBefore(line, p, maxM));
  });

  it('places 3,000 readings on a 480-piece line within the time budget', () => {
    const t = performance.now();
    for (let k = 0; k < 5; k++) for (const p of points) placeOnLine(line, p);
    expect(performance.now() - t).toBeLessThan(1_500);
  });

  it('keeps snapshots it has read, so a repeat call reads only the new slots, and never keeps a missing one', async () => {
    const reads: string[] = [];
    const written = new Set([0, 30, 60, 90].map(s => 1_800_000_000 + s));
    const store: LiveStore = async key => {
      reads.push(key);
      const slot = Number(key.match(/(\d+)\.json$/)![1]);
      return written.has(slot) ? JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt: slot, sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, records: [] }) : null;
    };
    const memo = snapshotMemo(10);
    const first = await snapshotsBetween(store, 'ttc', 1_800_000_000, 1_800_000_120, 30, memo);
    expect(first.map(s => s.capturedAt)).toEqual([...written].sort());
    reads.length = 0;
    written.add(1_800_000_120); // the newest slot is written after the first call
    const again = await snapshotsBetween(store, 'ttc', 1_800_000_000, 1_800_000_120, 30, memo);
    expect(again).toHaveLength(5);
    expect(reads).toEqual([liveSlotKey('ttc', 1_800_000_120)]);
  });

  it('keeps only what the half hour uses, each name once, and opens a few snapshots at a time (CIV-6239)', async () => {
    let open = 0, most = 0;
    const store: LiveStore = async key => {
      most = Math.max(most, ++open);
      await new Promise(done => setTimeout(done, 1));
      open--;
      const slot = Number(key.match(/(\d+)\.json$/)![1]);
      const record = { id: 'vehicle-4500', r: 'route-504', tripId: 'trip-50234020', d: null, lat: 43.6, lon: -79.4, t: slot, label: 'not used', nextStop: 'not used' };
      return JSON.stringify({ schemaVersion: LIVE_SNAPSHOT_V2_SCHEMA_VERSION, agency: 'ttc', capturedAt: slot, sourceTimestamp: null, tripsTimestamp: null, paceSec: 30, records: [record], headways: {}, tripsOk: true });
    };
    const memo = snapshotMemo(60);
    const snaps = await snapshotsBetween(store, 'ttc', 1_800_000_000, 1_800_001_770, 30, memo);
    expect(snaps).toHaveLength(60);
    expect(most).toBeLessThanOrEqual(6);
    expect(Object.keys(snaps[0].vehicles[0])).toEqual(['id', 'r', 'tripId', 'd', 'lat', 'lon', 't']);
    // The answer is the very snapshot kept, never a second copy of it.
    const again = await snapshotsBetween(store, 'ttc', 1_800_000_000, 1_800_001_770, 30, memo);
    expect(again.every((s, i) => s === snaps[i])).toBe(true);
  });

  it('holds no more snapshots than its limit', async () => {
    const memo = snapshotMemo(2);
    const snap = (n: number) => ({ capturedAt: n }) as never;
    memo.set('a', snap(1)); memo.set('b', snap(2)); memo.set('c', snap(3));
    expect([memo.get('a'), memo.get('b'), memo.get('c')].map(x => (x as { capturedAt: number } | undefined)?.capturedAt)).toEqual([undefined, 2, 3]);
  });
});

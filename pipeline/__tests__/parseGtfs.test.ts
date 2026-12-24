import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { Readable } from 'node:stream';
import { parseCsv, parseCsvStream, parseGtfsZip, truncateAtImplausibleJump, groupShapes, deinterleaveDuplicateSequences, detectClusteredJumps, repairClusteredJumps, synthesizeCalendarFromDates } from '../parseGtfs.js';
import type { GtfsCalendarDate } from '../../types/gtfs.js';

/** YYYYMMDD for a date offset by `days` from 2025-01-05 (a Sunday), for building fixture date lists. */
function dateStr(days: number): string {
  const d = new Date(2025, 0, 5 + days);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

function addedDates(serviceId: string, days: number[]): GtfsCalendarDate[] {
  return days.map(day => ({ service_id: serviceId, date: dateStr(day), exception_type: '1' }));
}

describe('truncateAtImplausibleJump', () => {
  it('leaves a well-formed, evenly-spaced shape untouched', () => {
    const points: [number, number][] = [
      [43.65, -79.38], [43.651, -79.381], [43.652, -79.382], [43.653, -79.383], [43.654, -79.384],
    ];
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });

  it('truncates at a single dramatic jump (Mi Transporte T14B_r2, #219)', () => {
    const points: [number, number][] = [
      [20.60, -103.38], [20.6005, -103.3805], [20.601, -103.381], [20.6015, -103.3815],
      [20.6058, -103.3850], // last good point before the jump
      [20.7541, -103.3591], // ~16.7km away — the corrupted jump
      [20.7537, -103.3587], // doubles back toward the start: the reversal that marks the jump as corruption
    ];
    const result = truncateAtImplausibleJump(points);
    expect(result).toEqual(points.slice(0, 5));
  });

  it('does not fire on naturally sparse shapes with no outlier (e.g. long rural rail segments)', () => {
    // Every segment is a similar, moderately large distance — no single segment
    // dominates relative to the others, so nothing should be truncated.
    const points: [number, number][] = [
      [43.0, -79.0], [43.05, -79.0], [43.10, -79.0], [43.15, -79.0], [43.20, -79.0],
    ];
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });

  it('leaves short shapes (fewer than 4 points) untouched', () => {
    const points: [number, number][] = [[20.0, -103.0], [25.0, -108.0]];
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });
});

/** Flat-earth walk: `count` points from `from`, each `stepM` metres further along compass `bearingDeg`. */
function walk(from: [number, number], bearingDeg: number, count: number, stepM: number): [number, number][] {
  const out: [number, number][] = [];
  let [lat, lon] = from;
  const b = (bearingDeg * Math.PI) / 180;
  for (let i = 0; i < count; i++) {
    lat += (stepM * Math.cos(b)) / 111320;
    lon += (stepM * Math.sin(b)) / (111320 * Math.cos((lat * Math.PI) / 180));
    out.push([lat, lon]);
  }
  return out;
}

/**
 * Dense 140 m shape heading `inBearing`, one long step of `stepM` heading `stepBearing`, then a
 * dense 140 m tail heading `outBearing`. Returns the points and the index of the last point before the step.
 */
function shapeWithStep(opts: { inBearing: number; stepBearing: number; outBearing: number; stepM: number; before?: number; after?: number }) {
  const { inBearing, stepBearing, outBearing, stepM, before = 30, after = 30 } = opts;
  const head: [number, number][] = [[43.0, -79.0], ...walk([43.0, -79.0], inBearing, before - 1, 140)];
  const stepEnd = walk(head[head.length - 1], stepBearing, 1, stepM)[0];
  const tail = walk(stepEnd, outBearing, after - 1, 140);
  return { points: [...head, stepEnd, ...tail], lastBeforeStep: head.length - 1 };
}

describe('truncateAtImplausibleJump long steps need a reversal', () => {
  it('keeps a straight 2.5 km step in 140 m spacing whole (rural highway)', () => {
    const { points } = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 0, stepM: 2500 });
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });

  it('still cuts a 16.7 km jump that reverses on the way out (T14B_r2 style, ~165 degrees)', () => {
    const { points, lastBeforeStep } = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 165, stepM: 16700 });
    expect(truncateAtImplausibleJump(points)).toEqual(points.slice(0, lastBeforeStep + 1));
  });

  it('still cuts a 16.7 km jump that reverses on the way in (~165 degrees)', () => {
    const { points, lastBeforeStep } = shapeWithStep({ inBearing: 195, stepBearing: 0, outBearing: 0, stepM: 16700 });
    expect(truncateAtImplausibleJump(points)).toEqual(points.slice(0, lastBeforeStep + 1));
  });

  it('keeps a 6.4 km step with a ~57 degree bend whole (Powell River style)', () => {
    const { points } = shapeWithStep({ inBearing: 0, stepBearing: 57, outBearing: 57, stepM: 6400 });
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });

  it('still cuts when the long step is the first segment (no bend into it to judge)', () => {
    const tail = walk([43.0, -79.0], 0, 30, 140);
    const points: [number, number][] = [[43.0, -79.0], ...walk([43.0, -79.0], 0, 1, 2500), ...tail.map(([la, lo]) => [la + 0.0225, lo] as [number, number])];
    expect(truncateAtImplausibleJump(points)).toEqual(points.slice(0, 1));
  });

  it('cuts at a bend into the step just over the threshold and keeps it just under (105 vs 95 degrees)', () => {
    const over = shapeWithStep({ inBearing: 0, stepBearing: 105, outBearing: 105, stepM: 3000 });
    expect(truncateAtImplausibleJump(over.points)).toEqual(over.points.slice(0, over.lastBeforeStep + 1));
    const under = shapeWithStep({ inBearing: 0, stepBearing: 95, outBearing: 95, stepM: 3000 });
    expect(truncateAtImplausibleJump(under.points)).toEqual(under.points);
  });

  it('cuts at a bend out of the step just over the threshold and keeps it just under (105 vs 95 degrees)', () => {
    const over = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 105, stepM: 3000 });
    expect(truncateAtImplausibleJump(over.points)).toEqual(over.points.slice(0, over.lastBeforeStep + 1));
    const under = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 95, stepM: 3000 });
    expect(truncateAtImplausibleJump(under.points)).toEqual(under.points);
  });

  it('still cuts a step with a 76 degree bend that teleports back onto the route (Rennes 0061-A-1090-3801 style)', () => {
    const leg1: [number, number][] = [[43.0, -79.0], ...walk([43.0, -79.0], 90, 42, 140)]; // east along one road
    const leg2 = walk(leg1[leg1.length - 1], 300, 28, 140); // loops back north-west
    const land = leg1[4]; // the long step ends exactly on leg1 again, ~4.9 km away, chord far from the route
    const tail = walk(land, 270, 10, 140);
    const points: [number, number][] = [...leg1, ...leg2, land, ...tail];
    expect(truncateAtImplausibleJump(points)).toEqual(points.slice(0, leg1.length + leg2.length));
  });

  it('keeps a long step that retraces the same highway on the return trip (Mount Waddington, Sarnia style)', () => {
    const a = walk([43.0, -79.0], 90, 15, 140);
    const b = walk(a[a.length - 1], 90, 1, 3000);
    const c = walk(b[0], 90, 11, 140);
    const back = walk(c[c.length - 1], 270, 11, 140);
    const ret = walk(back[back.length - 1], 270, 1, 3000);
    const d = walk(ret[0], 270, 15, 140);
    const points: [number, number][] = [...a, ...b, ...c, ...back, ...ret, ...d];
    expect(truncateAtImplausibleJump(points)).toEqual(points);
  });

  it('is not fooled by a one-point kink right after a straight step (emta 10311 style)', () => {
    const { points, lastBeforeStep } = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 0, stepM: 2100 });
    const [lat, lon] = points[lastBeforeStep + 1];
    // a single point 40 m back toward the step, then the road carries on straight north
    const kinked = [...points.slice(0, lastBeforeStep + 2), [lat - 40 / 111320, lon] as [number, number], ...points.slice(lastBeforeStep + 2)];
    expect(truncateAtImplausibleJump(kinked)).toEqual(kinked);
  });

  it('keeps a straight long step but still cuts at a later reversing step on the same shape', () => {
    const a = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 0, stepM: 2500, before: 20, after: 20 }).points;
    const stepEnd = walk(a[a.length - 1], 0, 1, 16700)[0];
    const points = [...a, stepEnd, ...walk(stepEnd, 165, 20, 140)];
    expect(truncateAtImplausibleJump(points)).toEqual(points.slice(0, a.length));
  });

  it('ignores tiny jitter segments next to the step when taking the direction', () => {
    const { points, lastBeforeStep } = shapeWithStep({ inBearing: 0, stepBearing: 0, outBearing: 165, stepM: 16700 });
    // 1 m reverse wiggle just before the step must not hide the real direction of travel
    const [lat, lon] = points[lastBeforeStep];
    const jittered = [...points.slice(0, lastBeforeStep + 1), [lat + 0.000004, lon] as [number, number], ...points.slice(lastBeforeStep + 1)];
    expect(truncateAtImplausibleJump(jittered)).toEqual(jittered.slice(0, lastBeforeStep + 2));
  });
});

describe('groupShapes', () => {
  it('keeps a continuous rail shape with naturally long gaps intact', () => {
    const points = [
      { shape_id: 'UP', shape_pt_lat: '43.70', shape_pt_lon: '-79.51', shape_pt_sequence: '1' },
      { shape_id: 'UP', shape_pt_lat: '43.701', shape_pt_lon: '-79.509', shape_pt_sequence: '2' },
      { shape_id: 'UP', shape_pt_lat: '43.702', shape_pt_lon: '-79.508', shape_pt_sequence: '3' },
      { shape_id: 'UP', shape_pt_lat: '43.72', shape_pt_lon: '-79.40', shape_pt_sequence: '4' },
      { shape_id: 'UP', shape_pt_lat: '43.721', shape_pt_lon: '-79.399', shape_pt_sequence: '5' },
    ];
    expect(groupShapes(points, new Set(['UP'])).shapes[0].points).toHaveLength(5);
  });
});

describe('deinterleaveDuplicateSequences', () => {
  it('resolves duplicate sequence numbers by nearest-neighbor continuity (Mi Transporte T14B_r1, #244)', () => {
    // Two physical paths concatenated under one shape_id, each sequence number
    // duplicated once per path. A plain sort-by-sequence would zigzag between
    // them; nearest-neighbor selection should keep only one continuous path.
    const pts = [
      { seq: 0, lat: 20.00, lon: -103.00 },
      { seq: 0, lat: 20.40, lon: -103.00 }, // other path's point at same sequence
      { seq: 1, lat: 20.01, lon: -103.00 },
      { seq: 1, lat: 20.41, lon: -103.00 },
      { seq: 2, lat: 20.02, lon: -103.00 },
      { seq: 2, lat: 20.42, lon: -103.00 },
    ];
    expect(deinterleaveDuplicateSequences(pts)).toEqual([
      [20.00, -103.00],
      [20.01, -103.00],
      [20.02, -103.00],
    ]);
  });

  it('passes sequences already in order straight through, unchanged', () => {
    const pts = [
      { seq: 0, lat: 43.650, lon: -79.380 },
      { seq: 1, lat: 43.651, lon: -79.381 },
      { seq: 2, lat: 43.652, lon: -79.382 },
    ];
    expect(deinterleaveDuplicateSequences(pts)).toEqual([
      [43.650, -79.380],
      [43.651, -79.381],
      [43.652, -79.382],
    ]);
  });

  it('is a no-op (equivalent to a plain sort) when there are no duplicate sequences', () => {
    const pts = [
      { seq: 2, lat: 43.652, lon: -79.382 },
      { seq: 0, lat: 43.650, lon: -79.380 },
      { seq: 1, lat: 43.651, lon: -79.381 },
    ];
    expect(deinterleaveDuplicateSequences(pts)).toEqual([
      [43.650, -79.380],
      [43.651, -79.381],
      [43.652, -79.382],
    ]);
  });
});

describe('detectClusteredJumps', () => {
  it('flags a real repro from Nancy Réseau Stan shape 10757$STAN-56$14: two sub-paths interleaved via unique (non-duplicate) sequence numbers', () => {
    // Leading/trailing filler at the shape's real ~26m median spacing, so the
    // median (computed across the whole shape) isn't skewed by this short
    // excerpt the way it would be with just the 22-point repro alone -- matches
    // how the real 446-point shape behaves (median stays small, jumps stand out).
    const filler: [number, number][] = Array.from({ length: 30 }, (_, i) => [48.678 + i * 0.00023, 6.160 + i * 0.00023]);
    // Points 283-296 exactly as published (sorted by their real, distinct shape_pt_sequence
    // values) -- no duplicates to key off of, but the path still zigzags: north (283-285),
    // snaps back ~250m south then east (286-294), snaps back north again (295-296).
    const points: [number, number][] = [
      ...filler,
      [48.68177032470703, 6.16294002532959],
      [48.681907653808594, 6.163816928863525],
      [48.68208694458008, 6.165071964263916],
      [48.68211364746094, 6.165280818939209],
      [48.68215560913086, 6.165363788604736],
      [48.68218231201172, 6.165460109710693],
      [48.682220458984375, 6.1656951904296875],
      [48.68230438232422, 6.166211128234863],
      [48.682273864746094, 6.166215896606445],
      [48.68454360961914, 6.168026924133301], // jump north
      [48.686790466308594, 6.168015956878662], // jump further north
      [48.68354797363281, 6.168540954589844], // snaps back south
      [48.68381118774414, 6.17014217376709],
      [48.683937072753906, 6.170985221862793],
      [48.6840934753418, 6.171936988830566],
      [48.68427276611328, 6.172421932220459],
      [48.68458557128906, 6.173192977905273],
      [48.68466567993164, 6.173373222351074],
      [48.684730529785156, 6.173602104187012],
      [48.68476867675781, 6.1738200187683105],
      [48.6883544921875, 6.173195838928223], // jumps north again
      [48.69043731689453, 6.175655841827393],
    ];
    expect(detectClusteredJumps(points)).toBe(true);
  });

  it('does not flag a well-formed shape with consistent spacing', () => {
    const points: [number, number][] = Array.from({ length: 20 }, (_, i) => [43.65 + i * 0.0003, -79.38 + i * 0.0003]);
    expect(detectClusteredJumps(points)).toBe(false);
  });

  it('does not flag a single isolated long segment (a real long block or highway stretch)', () => {
    // A genuine long gap that continues in the same direction afterward -- unlike
    // an interleaved/misplaced point, the bearing barely changes, so this isn't a
    // reversal at all regardless of the isolated-point bridge-savings check below.
    const points: [number, number][] = Array.from({ length: 8 }, (_, i) => [43.65 + i * 0.0003, -79.38 + i * 0.0003]);
    points.push([43.6521 + 0.01, -79.3779 + 0.01]);
    for (let i = 1; i <= 6; i++) {
      points.push([43.6521 + 0.01 + i * 0.0003, -79.3779 + 0.01 + i * 0.0003]);
    }
    expect(detectClusteredJumps(points)).toBe(false);
  });

  it('does not flag an isolated reversal where bridging saves little distance (real street-corner turn or terminus loop, TTC/WMATA false-positive regression)', () => {
    // Real TTC shape 1120145: the path turns ~105 degrees over a ~115m segment at
    // what is a genuine street corner, not a misplaced point. Bridging directly
    // only saves ~10% of the through-distance (113m vs 126m) -- far short of the
    // 25%+ savings seen in confirmed real corruption (Nancy: 33-88%). An earlier
    // version of the isolated-reversal check only required bridging to be
    // *any* amount shorter, which by the triangle inequality is true of nearly
    // every reversal -- this flagged 43 shapes across TTC/WMATA/TransLink alone,
    // all already rendering correctly in production.
    const points: [number, number][] = [
      ...Array.from({ length: 15 }, (_, i) => [43.787255 - i * 0.00002, -79.352947 + i * 0.00002] as [number, number]),
      [43.787255, -79.352947],
      [43.787338, -79.353018],
      [43.787642, -79.351645],
      ...Array.from({ length: 15 }, (_, i) => [43.787642 + i * 0.00002, -79.351645 - i * 0.00002] as [number, number]),
    ];
    expect(detectClusteredJumps(points)).toBe(false);
  });

  it('does not flag a densely-sampled real shape with a few long-but-straight segments (Rennes false-positive regression)', () => {
    // A real repro from STAR (Rennes) shape 0002-B-1071-2131: most points ~11m apart
    // (much denser than Nancy's ~26m), so several genuinely straight segments crossing
    // a bridge/open area are 8x+ that tiny median without being corrupt at all. Verified
    // against the real feed: these points' bearing barely changes (max ~34 degrees turn)
    // versus the ~174 degree reversal in the real Nancy corruption above -- an earlier,
    // distance-only version of this check flagged shapes like this one at up to 88%,
    // when visually every route rendered correctly on the street grid.
    const points: [number, number][] = [
      [48.1014595, -1.65963399], [48.10173035, -1.65992403], [48.10200119, -1.66015697],
      [48.1024704, -1.66088402], [48.1035614, -1.66271806], [48.10365295, -1.66275203],
      [48.10531235, -1.66542399], // long straight segment (bridge/open area), same bearing
      [48.10538101, -1.66554999], [48.10543823, -1.66567504], [48.1056633, -1.66604495],
      [48.10554123, -1.666116], [48.10486603, -1.66618395], [48.10477829, -1.66615605],
      [48.10476303, -1.66635001], [48.10457611, -1.66796803], [48.10414886, -1.67151499],
      [48.1041069, -1.67158699], [48.10427856, -1.67239499], [48.10426331, -1.67252803],
      [48.10438156, -1.67257094], [48.10469437, -1.67265999], [48.10577011, -1.67292404],
      [48.10702515, -1.67326796], [48.10748672, -1.673401], [48.10754776, -1.67335403],
      [48.10773849, -1.67340696], [48.10790253, -1.673473], [48.10886765, -1.67373896],
      [48.10978317, -1.67398703], [48.10987473, -1.673949],
    ];
    expect(detectClusteredJumps(points)).toBe(false);
  });

  it('does not flag a real isolated single-point reversal from Nancy shape 10757$STAN-68$70 (index 12) -- deliberately left alone by the general detector', () => {
    // Real points 0-39 as published (self-contained slice reproducing the shape's
    // own local median -- a shorter slice understates the median and misses the
    // flag, same lesson as the STAN-56 repro above). Point 12 sits ~239m from its
    // neighbors with a ~100 degree reversal and nothing else nearby is anomalous,
    // so MIN_CLUSTER=2 correctly leaves it alone -- a general isolated-reversal
    // heuristic was tried and rejected (see findClusteredJumpRanges doc comment).
    const points: [number, number][] = [
      [48.69089126586914, 6.12836217880249], [48.69093322753906, 6.1283159255981445],
      [48.69112014770508, 6.128424167633057], [48.691463470458984, 6.128377914428711],
      [48.69178009033203, 6.128335952758789], [48.69282913208008, 6.12818717956543],
      [48.69326400756836, 6.128158092498779], [48.694061279296875, 6.128070831298828],
      [48.694297790527344, 6.12808084487915], [48.694435119628906, 6.128068923950195],
      [48.694496154785156, 6.1280999183654785], [48.696083068847656, 6.125679016113281],
      [48.69601821899414, 6.123730182647705], // point 12 -- isolated misplaced outlier
      [48.69815444946289, 6.124143123626709], [48.699005126953125, 6.127620220184326],
      [48.7009391784668, 6.130112171173096], [48.7009391784668, 6.130109786987305],
      [48.701358795166016, 6.130214214324951], [48.70174789428711, 6.130317211151123],
      [48.70216369628906, 6.13042688369751], [48.70231246948242, 6.130483150482178],
      [48.702388763427734, 6.130557060241699], [48.702449798583984, 6.130702972412109],
      [48.70254898071289, 6.131021022796631], [48.702552795410156, 6.131042003631592],
      [48.70269012451172, 6.131475925445557], [48.70293426513672, 6.132115840911865],
      [48.70298385620117, 6.132338047027588], [48.70295715332031, 6.132547855377197],
      [48.70283508300781, 6.132954120635986], [48.70267105102539, 6.1335039138793945],
      [48.70258712768555, 6.133635997772217], [48.702491760253906, 6.133755207061768],
      [48.70238494873047, 6.133823871612549], [48.70231246948242, 6.133840084075928],
      [48.702239990234375, 6.133823871612549], [48.702178955078125, 6.133800983428955],
      [48.702056884765625, 6.133726119995117], [48.701881408691406, 6.133551120758057],
      [48.70161819458008, 6.133306980133057],
    ];
    expect(detectClusteredJumps(points)).toBe(false);
  });
});

describe('repairClusteredJumps', () => {
  it('repairs the real Nancy Réseau Stan repro by excising the interleaved detour and bridging directly', () => {
    // Real points 250-299 of shape 10757$STAN-56$14 (not synthetic filler -- a shorter
    // synthetic lead-in doesn't reproduce the real shape's local point density closely
    // enough, and skews which range gets flagged). Real points 283/285 each source an
    // anomalous jump; the interleaved detour is points 284-285, which should be excised
    // so point 283 connects directly to point 286.
    const points: [number, number][] = [
      [48.677207946777344, 6.156075954437256], [48.6772346496582, 6.156259059906006],
      [48.677310943603516, 6.156632900238037], [48.677398681640625, 6.157092094421387],
      [48.67747116088867, 6.1573591232299805], [48.67755889892578, 6.157773017883301],
      [48.6776123046875, 6.158036231994629], [48.67770004272461, 6.158350944519043],
      [48.67781448364258, 6.158731937408447], [48.67784881591797, 6.158837795257568],
      [48.67788314819336, 6.15882682800293], [48.677886962890625, 6.158839225769043],
      [48.678104400634766, 6.159524917602539], [48.67823791503906, 6.159409046173096],
      [48.68003463745117, 6.157853126525879], [48.6808967590332, 6.157077789306641],
      [48.68093490600586, 6.157388210296631], [48.680999755859375, 6.157711029052734],
      [48.6810188293457, 6.157822132110596], [48.68098068237305, 6.157826900482178],
      [48.68107986450195, 6.158420085906982], [48.68123245239258, 6.159379005432129],
      [48.6813850402832, 6.160378932952881], [48.68147277832031, 6.160921096801758],
      [48.68167495727539, 6.16230583190918], [48.68177032470703, 6.16294002532959],
      [48.681907653808594, 6.163816928863525], [48.68208694458008, 6.165071964263916],
      [48.68211364746094, 6.165280818939209], [48.68215560913086, 6.165363788604736],
      [48.68218231201172, 6.165460109710693], [48.682220458984375, 6.1656951904296875],
      [48.68230438232422, 6.166211128234863],
      [48.682273864746094, 6.166215896606445], // point 283
      [48.68454360961914, 6.168026924133301], // point 284 -- detour, should be excised
      [48.686790466308594, 6.168015956878662], // point 285 -- detour, should be excised
      [48.68354797363281, 6.168540954589844], // point 286 -- should connect directly after repair
      [48.68381118774414, 6.17014217376709], [48.683937072753906, 6.170985221862793],
      [48.6840934753418, 6.171936988830566], [48.68427276611328, 6.172421932220459],
      [48.68458557128906, 6.173192977905273], [48.68466567993164, 6.173373222351074],
      [48.684730529785156, 6.173602104187012], [48.68476867675781, 6.1738200187683105],
      [48.6883544921875, 6.173195838928223], [48.69043731689453, 6.175655841827393],
      [48.6904296875, 6.17564582824707], [48.690582275390625, 6.175548076629639],
      [48.69109344482422, 6.175191879272461],
    ];
    const result = repairClusteredJumps(points);
    expect(result.repaired).toBe(true);
    expect(result.points).not.toContainEqual([48.68454360961914, 6.168026924133301]);
    expect(result.points).not.toContainEqual([48.686790466308594, 6.168015956878662]);
    expect(result.points).toContainEqual([48.682273864746094, 6.166215896606445]);
    expect(result.points).toContainEqual([48.68354797363281, 6.168540954589844]);
    expect(detectClusteredJumps(result.points)).toBe(false);
    // Small, localized excision -- not a wholesale truncation of the shape.
    expect(points.length - result.points.length).toBeLessThan(5);
  });

  it('is a no-op on a well-formed shape with nothing to repair', () => {
    const points: [number, number][] = Array.from({ length: 20 }, (_, i) => [43.65 + i * 0.0003, -79.38 + i * 0.0003]);
    const result = repairClusteredJumps(points);
    expect(result.repaired).toBe(true);
    expect(result.points).toEqual(points);
  });

});

describe('groupShapes skipClusteredJumpRepair (#433)', () => {
  // Nancy Reseau Stan 10757$STAN-56$14 excerpt with its interleaved detour (points 284-285).
  const points: [number, number][] = [
    ...Array.from({ length: 30 }, (_, i) => [48.678 + i * 0.00023, 6.160 + i * 0.00023] as [number, number]),
    [48.682273864746094, 6.166215896606445],
    [48.68454360961914, 6.168026924133301],
    [48.686790466308594, 6.168015956878662],
    [48.68354797363281, 6.168540954589844],
    [48.68381118774414, 6.17014217376709], [48.683937072753906, 6.170985221862793],
    [48.6840934753418, 6.171936988830566], [48.68427276611328, 6.172421932220459],
    [48.68476867675781, 6.1738200187683105],
    [48.6883544921875, 6.173195838928223], [48.69043731689453, 6.175655841827393],
    ...Array.from({ length: 20 }, (_, i) => [48.6905 + i * 0.00023, 6.1757 + i * 0.00023] as [number, number]),
  ];
  const rows = points.map(([lat, lon], i) => ({ shape_id: 's', shape_pt_lat: String(lat), shape_pt_lon: String(lon), shape_pt_sequence: String(i + 1) }));

  it('repairs a flagged shape by default', () => {
    const { shapes, anomalies } = groupShapes(rows);
    expect(anomalies[0]).toMatchObject({ clusteredJumps: true, repairedClusteredJumps: true });
    expect(shapes[0].points.length).toBeLessThan(points.length);
  });

  it('leaves it raw, still flagged, when the agency opts out (Streamline Goldline)', () => {
    const { shapes, anomalies } = groupShapes(rows, new Set(), { skipClusteredJumpRepair: true });
    expect(anomalies[0]).toMatchObject({ clusteredJumps: true, repairedClusteredJumps: false });
    expect(shapes[0].points).toEqual(points);
  });

  it('cuts at a long reversing step, then still detects and repairs the clustered jumps in the kept prefix', () => {
    // The excerpt above (which repairs cleanly on its own) followed by a 16.7 km step due north
    // and a tail doubling back at 165 degrees: the long-step guard cuts there, and the clustered
    // jump guard then reads the kept prefix alone, exactly as when it recomputed its lengths.
    const jumpEnd = walk(points[points.length - 1], 0, 1, 16700)[0];
    const all = [...points, jumpEnd, ...walk(jumpEnd, 165, 20, 140)];
    const cutRows = all.map(([lat, lon], i) => ({ shape_id: 's', shape_pt_lat: String(lat), shape_pt_lon: String(lon), shape_pt_sequence: String(i + 1) }));
    const { shapes, anomalies } = groupShapes(cutRows);
    expect(anomalies[0]).toMatchObject({ truncated: true, clusteredJumps: true, repairedClusteredJumps: true });
    expect(shapes[0].points).not.toContainEqual(jumpEnd);
    expect(shapes[0].points).not.toContainEqual([48.68454360961914, 6.168026924133301]);
    expect(shapes[0].points.length).toBeLessThan(points.length);
  });

  it('flags repeated sequence numbers through groupShapes, on the one continuous path', () => {
    const dupRows = [
      { shape_id: 'dup', shape_pt_lat: '20.00', shape_pt_lon: '-103.00', shape_pt_sequence: '1' },
      { shape_id: 'dup', shape_pt_lat: '20.40', shape_pt_lon: '-103.00', shape_pt_sequence: '1' },
      { shape_id: 'dup', shape_pt_lat: '20.01', shape_pt_lon: '-103.00', shape_pt_sequence: '2' },
      { shape_id: 'dup', shape_pt_lat: '20.41', shape_pt_lon: '-103.00', shape_pt_sequence: '2' },
      { shape_id: 'dup', shape_pt_lat: '20.02', shape_pt_lon: '-103.00', shape_pt_sequence: '3' },
      { shape_id: 'dup', shape_pt_lat: '20.42', shape_pt_lon: '-103.00', shape_pt_sequence: '3' },
    ];
    const { shapes, anomalies } = groupShapes(dupRows);
    expect(anomalies[0]).toMatchObject({ deinterleaved: true, truncated: false, clusteredJumps: false });
    expect(shapes[0].points).toEqual([[20, -103], [20.01, -103], [20.02, -103]]);
  });
});

describe('synthesizeCalendarFromDates', () => {
  it('does not promote holiday-observed cross-day-type dates to regular weekly service (SCT route 66, #338)', () => {
    // A year-round Sunday-schedule service_id, plus a handful of holiday dates where the
    // agency ran Sunday-level service on a weekday holiday instead -- the real-world SCT
    // "66-01 (SUN)" pattern: 52 real Sundays, 2 holiday Mondays, 2 holiday Thursdays, 1
    // holiday Wednesday, 1 holiday Friday (58 dates total, spanning the full year).
    const sundays = Array.from({ length: 52 }, (_, i) => i * 7); // day-of-week offsets landing on Sunday
    const dates: GtfsCalendarDate[] = [
      ...addedDates('66-01 (SUN)', sundays),
      ...addedDates('66-01 (SUN)', [1, 204]), // two holiday Mondays
      ...addedDates('66-01 (SUN)', [4, 249]), // two holiday Thursdays
      ...addedDates('66-01 (SUN)', [3]), // one holiday Wednesday
      ...addedDates('66-01 (SUN)', [5]), // one holiday Friday
    ];
    const result = synthesizeCalendarFromDates(dates);
    const entry = result.find(c => c.service_id === '66-01 (SUN)');
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({
      monday: '0', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0',
      sunday: '1',
    });
  });

  it('still flags a genuine short-period single-day-of-week block (e.g. a real 3-week Monday-only service)', () => {
    const dates = addedDates('holiday-shuttle', [1, 8, 15]); // three consecutive Mondays
    const result = synthesizeCalendarFromDates(dates);
    const entry = result.find(c => c.service_id === 'holiday-shuttle');
    expect(entry).toMatchObject({ monday: '1', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '0' });
  });

  it('drops a single-occurrence service_id entirely, leaving it to getActiveServiceIds Step 2 (WSF/GO-Transit-style daily service_ids)', () => {
    const dates = addedDates('20250115', [10]);
    const result = synthesizeCalendarFromDates(dates);
    expect(result.find(c => c.service_id === '20250115')).toBeUndefined();
  });

  it('still flags a normal full-year Monday-Friday service on all five weekdays (no regression on the common case)', () => {
    const weekdayOffsets = Array.from({ length: 52 }, (_, week) => [1, 2, 3, 4, 5].map(d => week * 7 + d)).flat();
    const dates = addedDates('regular-weekday', weekdayOffsets);
    const result = synthesizeCalendarFromDates(dates);
    const entry = result.find(c => c.service_id === 'regular-weekday');
    expect(entry).toMatchObject({
      monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0',
    });
  });
});

describe('parseGtfsZip keepLongShapeJumps (#776)', () => {
  // ~40 m town spacing, then a 2.7 km step on the highway, then more town points. `tailDir` is the
  // direction of the second town section: +1 continues north (straight highway, RCT 20), -1 doubles
  // back south (a reversal at the step, the corruption signature).
  async function feed(tailDir: 1 | -1, routeType = 3): Promise<ArrayBuffer> {
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name,agency_url,agency_timezone\na,RCT,https://x,America/Los_Angeles\n');
    zip.file('routes.txt', `route_id,agency_id,route_short_name,route_type\n120,a,20,${routeType}\n`);
    zip.file('trips.txt', 'route_id,service_id,trip_id,shape_id,direction_id\n120,s,t1,trunk,1\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\np,P,40.78,-124.16\n');
    zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nt1,08:00:00,08:00:00,p,1\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\ns,1,1,1,1,1,0,0,20260101,20261231\n');
    const rows = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence'];
    let seq = 0;
    for (let i = 0; i < 10; i++) rows.push(`trunk,${(40.78 + i * 0.00036).toFixed(6)},-124.16,${seq++}`);
    for (let i = 0; i < 10; i++) rows.push(`trunk,${(40.81 + tailDir * i * 0.00036).toFixed(6)},-124.16,${seq++}`);
    zip.file('shapes.txt', rows.join('\n') + '\n');
    return zip.generateAsync({ type: 'arraybuffer' });
  }

  it('truncates a bus shape at a long step that reverses, by default', async () => {
    const gtfs = await parseGtfsZip(await feed(-1));
    expect(gtfs.shapes.find(s => s.id === 'trunk')!.points).toHaveLength(10);
  });

  it('keeps a straight long step whole by default (RCT 20 highway)', async () => {
    const gtfs = await parseGtfsZip(await feed(1));
    expect(gtfs.shapes.find(s => s.id === 'trunk')!.points).toHaveLength(20);
  });

  it('keeps the whole shape when the agency opts in, even with a reversal', async () => {
    const gtfs = await parseGtfsZip(await feed(-1), undefined, { keepLongShapeJumps: true });
    expect(gtfs.shapes.find(s => s.id === 'trunk')!.points).toHaveLength(20);
  });

  // CIV-6706 (#2006): NJ Transit's trains leave New York Penn with two points a metre apart, then a 3 km step under the Hudson.
  // With no direction to judge the step by, the guard cut the line there and its stations fell off it.
  it('keeps a line whose first real step is a tunnel when the agency opts in (NJ Transit out of New York Penn)', async () => {
    const zip = await JSZip.loadAsync(await feed(1, 2));
    const rows = ['shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence', 'trunk,40.750046,-73.992358,1', 'trunk,40.750048,-73.992366,2'];
    for (let i = 0; i < 10; i++) rows.push(`trunk,${(40.762999 + i * 0.0003).toFixed(6)},${(-74.02259 - i * 0.0007).toFixed(6)},${i + 3}`);
    zip.file('shapes.txt', rows.join('\n') + '\n');
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    expect((await parseGtfsZip(buf)).shapes[0].points).toHaveLength(2);
    expect((await parseGtfsZip(buf, undefined, { keepLongShapeJumps: true })).shapes[0].points).toHaveLength(12);
  });

  it('cuts a rail shape at a reversal as it cuts a bus shape (CIV-2025: no rail exemption)', async () => {
    const gtfs = await parseGtfsZip(await feed(-1, 2));
    expect(gtfs.shapes.find(s => s.id === 'trunk')!.points).toHaveLength(10);
  });
});

describe('parseCsv blank lines (#835)', () => {
  const base = 'route_id,service_id,trip_id\r\n1,a,t1\r\n';
  it.each([
    ['a spaces-only line', '  \r\n'],
    ['a tab-only line', '\t\r\n'],
    ['a commas-only line', ',,,\r\n'],
  ])('ignores %s', (_name, tail) => {
    expect(parseCsv<{ trip_id: string }>(base + tail)).toEqual([{ route_id: '1', service_id: 'a', trip_id: 't1' }]);
  });
});

describe('streaming parse for files too big for one string (CIV-114)', () => {
  const csv = '\uFEFF"trip_id","stop_id",stop_headsign\r\nt1,s1,"Caf\u00e9, \u4e2d\u6587"\r\n  \r\nt2,s2,\r\nt3,s3,"two\nlines"\r\n';

  it('gives the same rows as parseCsv, even when chunks split multi-byte characters', async () => {
    const bytes = Buffer.from(csv, 'utf8');
    const pieces = Array.from({ length: Math.ceil(bytes.length / 3) }, (_, i) => bytes.subarray(i * 3, i * 3 + 3));
    const rows = await parseCsvStream<Record<string, string>>(Readable.from(pieces, { objectMode: false }));
    expect(rows).toEqual(parseCsv(csv));
    expect(rows).toHaveLength(3);
  });

  it('parseGtfsZip reads every file the same through the streaming path (forced by a 1-byte threshold)', async () => {
    const zip = new JSZip();
    zip.file('agency.txt', 'agency_id,agency_name\r\na,Alpha\r\n');
    zip.file('routes.txt', 'route_id,agency_id,route_short_name\r\nr1,a,1\r\n');
    zip.file('trips.txt', 'route_id,service_id,trip_id\r\nr1,wk,t1\r\n');
    zip.file('stops.txt', 'stop_id,stop_name,stop_lat,stop_lon\r\ns1,Caf\u00e9,1,1\r\ns2,Two,2,2\r\n');
    zip.file('stop_times.txt', 'trip_id,arrival_time,departure_time,stop_id,stop_sequence\r\nt1,08:00:00,08:00:00,s1,1\r\nt1,08:10:00,08:10:00,s2,2\r\n');
    zip.file('calendar.txt', 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\r\nwk,1,1,1,1,1,0,0,20260101,20261231\r\n');
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    const normal = await parseGtfsZip(buf);
    const streamed = await parseGtfsZip(buf, undefined, { streamMinBytes: 1 });
    expect(streamed).toEqual(normal);
    expect(streamed.stopTimes).toHaveLength(2);
  });
});

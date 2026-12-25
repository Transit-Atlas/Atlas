import { describe, it, expect } from 'vitest';
import { sharedStretchStopPass } from '../../../shared/frequencySegments';

/**
 * CIV-6813: TTC 123 northbound broke at one stop near Long Branch, because the nearest southbound stop is 374 m away and
 * the match stops at 300 m. One such stop is drawn through; anything longer, or slower, stays as it was.
 */
const LON = [0, 0.004, 0.008, 0.012, 0.016, 0.02, 0.024]; // about 445 m apart

interface Options { missing?: number[]; detour?: number; slow?: Record<string, number>; maxHeadway?: number }

/** Two branches each way on one street; `missing` are the places with no stop on the way back, `detour` how far off (in degrees) the way back runs there. */
function northbound({ missing = [3], detour = 0, slow = {}, maxHeadway = 15 }: Options = {}) {
  const out = LON.map((_, i) => `n${i}`);
  const back = LON.map((_, i) => i).filter(i => !missing.includes(i)).reverse().map(i => `s${i}`);
  const x = (id: string) => LON[Number(id.slice(1))];
  const row = (order: string[], directionId: number, headsign: string): GeoJSON.Feature => {
    const line: number[][] = [], at: number[] = [];
    let run = 0;
    const go = (to: number[]) => { const last = line.at(-1); if (last) run += Math.hypot(to[0] - last[0], to[1] - last[1]); line.push(to); };
    for (const s of order) {
      if (detour && s === 's2') { go([LON[4], detour]); go([LON[2], detour]); }
      go([x(s), 0]);
      at.push(run);
    }
    const own = Object.fromEntries(order.map(s => [s, { midday: 28 }]));
    return {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: line },
      properties: {
        agencySlug: 'ttc', routeId: '123', routeBranch: null, directionId, headsign, day: 'Weekday',
        tier: '30', headway: 28, worstDirectionHeadway: 28,
        headwayByPeriod: { midday: 28 }, worstDirectionHeadwayByPeriod: { midday: 28 },
        minStopHeadwayByPeriod: { midday: 28 }, headwayByPeriodSustained: { midday: true },
        stopOrder: order, stopPositions: at.map(m => m / run),
        stopPeriodHeadways: own, stopPeriodCoverageHeadways: own,
        sharedStretches: [{ from: 0, to: order.length - 1, with: [] }],
        sharedStops: Object.fromEntries(order.map(s => [s, { periods: [null, slow[s] ?? 14], coverage: [null, slow[s] ?? 14] }])),
      },
    };
  };
  const points = [...out, ...back].map((s): GeoJSON.Feature => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [x(s), 0] }, properties: { stopId: s },
  }));
  const rows = [row(out, 0, 'Shorncliffe'), row(out, 0, 'Kipling Station'), row(back, 1, 'Long Branch'), row(back, 1, 'Sherway')];
  return sharedStretchStopPass(rows, [...rows, ...points], 'midday', maxHeadway, { includePassing: maxHeadway === Infinity })
    .find(r => r.feature === rows[0]);
}

describe('one stop with no opposite stop near enough (CIV-6813)', () => {
  it('is drawn through when it, its neighbours and the opposite direction all pass', () => {
    const pass = northbound();
    expect(pass?.ranges).toEqual([[0, 6]]);
    expect(pass?.values.get(3)).toBe(14);
  });

  it('leaves a gap of two stops', () => {
    expect(northbound({ missing: [3, 4] })?.ranges).toEqual([[0, 2], [5, 6]]);
  });

  it('leaves the gap when the stop itself is too slow', () => {
    expect(northbound({ slow: { n3: 20 } })?.ranges).toEqual([[0, 2], [4, 6]]);
  });

  it('leaves the gap when a stop beside it is too slow', () => {
    expect(northbound({ slow: { n4: 20 } })?.ranges).toEqual([[0, 2], [5, 6]]);
  });

  it('leaves the gap when the opposite direction is too slow beside it', () => {
    expect(northbound({ slow: { s4: 20 } })?.ranges).toEqual([[0, 2], [5, 6]]);
  });

  it('leaves the gap where the way back runs on another street, past the 300 m an opposite stop may be', () => {
    expect(northbound({ detour: 0.0025 })?.ranges).toEqual([[0, 6]]); // about 280 m
    expect(northbound({ detour: 0.0029 })?.ranges).toEqual([[0, 2], [4, 6]]); // about 320 m
  });

  it('never starts or ends the drawn line at such a stop', () => {
    expect(northbound({ missing: [0] })?.ranges).toEqual([[1, 6]]);
    expect(northbound({ missing: [6] })?.ranges).toEqual([[0, 5]]);
  });

  it('changes nothing with no filter on', () => {
    expect(northbound({ maxHeadway: Infinity })?.ranges).toEqual([[0, 2], [4, 6]]);
  });
});

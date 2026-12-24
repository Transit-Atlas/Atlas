import { describe, expect, it } from 'vitest';
import { directionStretches, middleStop } from '../stretchDirections.js';
import type { DirectionTrip } from '../tripSets.js';

// CIV-6060 (#1873): TTC 133 southbound read at 11597, the one stop the version without Centenary Hospital skips.
// CIV-6387: the skip test reads each trip's own stop order, so loops and out-of-order stops don't count as skipping.
describe('middleStop (CIV-6060, CIV-6387)', () => {
  const stops = ['a', 'b', '1379', '11597', '7700', 'f', 'g'];
  const viaHospital = [...stops];
  const direct = stops.filter(s => s !== '11597');

  it('never reads at a stop some trips pass by while another stop is left', () => {
    const trips = [viaHospital, viaHospital, viaHospital, direct];
    expect(middleStop(stops, trips)).not.toBe('11597');
    expect(['1379', '7700']).toContain(middleStop(stops, trips));
  });

  it('still reads at the middle stop when every trip serves it', () => {
    expect(middleStop(stops, [viaHospital, viaHospital])).toBe('11597');
  });

  it('a short trip that ends before the stop does not count as passing it by', () => {
    expect(middleStop(stops, [viaHospital, viaHospital, ['a', 'b', '1379']])).toBe('11597');
  });

  it('a loop that serves the stops either side on different legs does not pass the stop by', () => {
    // Out a, b, 1379, then a loop elsewhere, back by 7700, f, g: 1379 and 7700 are never next to each other.
    const loop = ['a', 'b', '1379', 'x1', 'x2', 'x3', '7700', 'f', 'g'];
    expect(middleStop(stops, [viaHospital, viaHospital, loop])).toBe('11597');
  });

  it('a trip that serves the stops either side in the other order does not pass the stop by', () => {
    const reversed = ['g', 'f', '7700', '1379', 'b', 'a'];
    expect(middleStop(stops, [viaHospital, viaHospital, reversed])).toBe('11597');
  });

  it('never moves to a stop that drops a trip the skipped stop had (CCTA 86 lost its AM figure)', () => {
    // 2 AM trips serve 11597 but not 'pm' (and skip 1379); 2 PM trips serve both; 3 PM trips skip 11597 and serve 'pm'.
    const line = ['a', 'b', '1379', '11597', 'pm', '7700', 'g'];
    const am = ['a', 'b', '11597', '7700', 'g'];
    const pmBoth = ['a', 'b', '1379', '11597', 'pm', '7700', 'g'];
    const pmSkip = ['a', 'b', '1379', 'pm', '7700', 'g'];
    const at = middleStop(line, [am, am, pmBoth, pmBoth, pmSkip, pmSkip, pmSkip]);
    expect(at).toBe('b');
  });

  it('CIV-6794: never moves to a stop where every trip ends (New Haven Line to Grand Central)', () => {
    const trips = [viaHospital, viaHospital, viaHospital, direct];
    expect(middleStop(stops, trips)).toBe('1379');
    expect(middleStop(stops, trips, new Set(['1379', 'g']))).toBe('7700');
  });

  it('CIV-6794: never moves to a stop where some trips end (Metra UP-N outbound to Winnetka)', () => {
    const short = ['a', 'b', '1379'];
    const trips = [viaHospital, viaHospital, viaHospital, direct, short];
    expect(middleStop(stops, trips)).toBe('1379');
    expect(middleStop(stops, trips, new Set(['1379', 'g']))).toBe('7700');
  });

  it('CIV-6794: the middle stop itself stays where some trips end there and none pass it by', () => {
    expect(middleStop(stops, [viaHospital, viaHospital, ['a', 'b', '1379', '11597']], new Set(['11597', 'g']))).toBe('11597');
  });

  it('CIV-6794: stays at the skipped middle stop when every other stop is out', () => {
    expect(middleStop(stops, [viaHospital, viaHospital, viaHospital, direct], new Set(stops))).toBe('11597');
  });

  it('falls back to the majority stops when every one is passed by', () => {
    const odd = ['a', '1379', '7700', 'g'];
    const even = ['a', 'b', '11597', 'f', 'g'];
    expect(stops).toContain(middleStop(stops, [odd, even, viaHospital]));
  });
});

// CIV-6794: the reader works out from the trips themselves which stops they only arrive at.
describe('main stretch measuring stop at a last stop (CIV-6794)', () => {
  const line = ['s1', 's2', 's3', 'end'];
  const coord = (id: string) => [40 + line.indexOf(id) * 0.01, -74] as [number, number];
  /** Every other trip is an express past s3, the middle stop. */
  const trips = (final: boolean): DirectionTrip[] => Array.from({ length: 60 }, (_, i) => ({
    tripId: `t${i}`,
    visits: line.filter(id => i % 2 === 0 || id !== 's3').map((stopId, j) => ({ stopId, minutes: 360 + i * 15 + j * 5, ...(final && stopId === 'end' ? { final: true } : {}) })),
  }));

  it('stays off the stop every trip ends at, and moves there when trips leave from it', () => {
    expect(directionStretches('NH::1::Weekday', trips(true), coord).main!.refStop).toBe('s2');
    expect(['s2', 'end']).toContain(directionStretches('NH::1::Weekday', trips(false), coord).main!.refStop);
  });

  it('stays off a stop where only some trips end (Metra UP-N at Winnetka)', () => {
    // s4 is the middle stop, which the express trips skip; the short trips end at s5, the nearest stop after it, and s3 is next.
    const six = ['s1', 's2', 's3', 's4', 's5', 's6', 's7'];
    const at = (id: string) => [40 + six.indexOf(id) * 0.01, -74] as [number, number];
    const run = (i: number, ids: string[]): DirectionTrip => ({
      tripId: `n${i}`, visits: ids.map((stopId, j) => ({ stopId, minutes: 360 + i * 15 + j * 5, ...(j === ids.length - 1 ? { final: true } : {}) })),
    });
    const all = Array.from({ length: 60 }, (_, i) => run(i, i % 3 === 0 ? six.filter(id => id !== 's4') : i % 3 === 1 ? six : six.slice(0, 5)));
    expect(directionStretches('UPN::0::Weekday', all, at).main!.refStop).not.toBe('s5');
  });

  it('a branch may still move to a stop where some trips end (Metro-North Harlem Line at Mt Kisco)', () => {
    // Half the trips end at m4, the rest run the branch b1-b11. A few express trips skip b6, its middle stop; two short trips end at b5.
    const trunk = ['m1', 'm2', 'm3', 'm4'], branch = Array.from({ length: 11 }, (_, i) => `b${i + 1}`), all = [...trunk, ...branch];
    const at = (id: string) => [40 + all.indexOf(id) * 0.02, -74] as [number, number];
    const run = (i: number, ids: string[]): DirectionTrip => ({
      tripId: `h${i}`, visits: ids.map((stopId, j) => ({ stopId, minutes: 360 + i * 9 + j * 5, ...(j === ids.length - 1 ? { final: true } : {}) })),
    });
    const odd = new Map([[41, all.slice(0, 9)], [71, all.slice(0, 9)], [21, all.filter(id => id !== 'b6')], [51, all.filter(id => id !== 'b6')]]);
    const trips = Array.from({ length: 90 }, (_, i) => run(i, odd.get(i) ?? (i % 2 === 0 ? trunk : all)));
    const { main, tails } = directionStretches('H::0::Weekday', trips, at);
    expect(main?.stops).toEqual(trunk);
    expect(tails.find(t => t.stops.includes('b6'))?.refStop).toBe('b5');
  });
});

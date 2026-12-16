import { afterEach, describe, expect, it, vi } from 'vitest';
import { periodEdge, slowStartEdge } from '../periodEdges';

// CIV-1411 (Ryan, 2026-11-13): a period that starts slowly reads "every N from <time>" on the card, as a
// period with no service before that time already does (#1277, #934). N is the longest wait from that time
// on, rounded up, so it never reads better than the service runs. On unless ATLAS_SLOW_START_FROM=0.
const AM = { start: 360, end: 540 };
const every = (step: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

// TTC Line 5 westbound at Laird (feed S1000544, Wednesday 2026-11-18): 6:06, 6:26, 6:46, every 8.5 to 7:28, then every 3.6.
const line5 = [366, 386, 406, ...every(8.5, 414, 440), ...every(3.6, 448.2, 539)];
// Hamilton 51 inbound: every 20 until 7:54, then every 10, then 7-9: slow for more than half the period.
const hamilton51 = [...every(20, 375.4, 474), ...every(10, 484, 504), ...every(8, 512, 539)];

afterEach(() => vi.unstubAllEnvs());

describe('slow start: "every N from <time>" (CIV-1411)', () => {
  it('Line 5 AM reads every 4 from 7:28 (longest wait 3.6), its value (20) set by the slow start', () => {
    const edge = slowStartEdge(line5, AM.start, AM.end, 20);
    expect(edge?.from).toBeCloseTo(448.2, 1);
    expect(edge?.every).toBe(4);
  });

  it('a steady run that slows again later in the period is not a slow start (LA Metro 165: every 8 from 7:04, every 15 from 8:17)', () => {
    const la165 = [369, 393, 408, 424, ...every(8, 432, 497), ...every(15, 512, 539)];
    expect(slowStartEdge(la165, AM.start, AM.end, 24)).toBeNull();
  });

  it('reads the whole-minute stop times the pipeline keeps (Line 5: 7:19 to 7:27 is 8, a slow gap against 4)', () => {
    const minutes = [366, 386, 406, 413, 422, 430, 439, 447, 452, 456, ...every(3.6, 459.9, 539).map(Math.floor)];
    // The longest wait from 7:27 is 7:27 to 7:32: every 5, not the typical 4.
    expect(slowStartEdge(minutes, AM.start, AM.end, 20)).toEqual({ from: 447, every: 5, before: 20 });
  });

  it('names the longest wait from that time on, not the typical gap (Halifax 1: every 10-15 from 6:30)', () => {
    const halifax1 = [360, 390, ...every(15, 390 + 15, 435), ...every(10, 443, 539)];
    expect(slowStartEdge(halifax1, AM.start, AM.end, 30)).toEqual({ from: 390, every: 15, before: 30 });
  });

  it('lists the buses before the steady run where their longest wait would point at one that does not run (CIV-6272)', () => {
    // RFTA BRT toward West Glenwood at Rubey Park, weekday midday, 2026-12-16: 9:05, 1:20, then every 15 from 1:50 PM.
    expect(slowStartEdge([545, 800, 830, 845, 860, 875, 890], 540, 900, 255)).toEqual({ from: 830, every: 15, before: 255, early: [545, 800] });
    expect(slowStartEdge([360, 398, ...every(15, 413, 539)], AM.start, AM.end, 38)).toEqual({ from: 398, every: 15, before: 38 });
  });

  it('is on unless switched off, and periodEdge reads it', () => {
    expect(periodEdge(line5, AM.start, AM.end, 20)?.from).toBeCloseTo(448.2, 1);
    vi.stubEnv('ATLAS_SLOW_START_FROM', '0');
    expect(periodEdge(line5, AM.start, AM.end, 20)).toBeNull();
  });

  it('a start that stays slow past the period midpoint keeps its plain longest wait (Hamilton 51)', () => {
    expect(slowStartEdge(hamilton51, AM.start, AM.end, 20)).toBeNull();
  });

  it('a hole after the steady run starts, or an early end, is not a slow start', () => {
    const hole = [366, 386, ...every(4, 406, 470), ...every(4, 495, 539)];
    expect(slowStartEdge(hole, AM.start, AM.end, 25)).toBeNull();
    const earlyEnd = [366, 386, ...every(4, 406, 500)];
    expect(slowStartEdge(earlyEnd, AM.start, AM.end, 40)).toBeNull();
  });

  it('a single hole in service that already ran at the steady pace is not a slow start', () => {
    const hole = [...every(10, 540, 630), ...every(10, 675, 895)];
    expect(slowStartEdge(hole, 540, 900, 45)).toBeNull();
  });

  it('the value must come from the slow start, and be over twice the steady gap', () => {
    expect(slowStartEdge(line5, AM.start, AM.end, 30)).toBeNull();
    const mild = [...every(7, 360, 400), ...every(5, 405, 539)];
    expect(slowStartEdge(mild, AM.start, AM.end, 7)).toBeNull();
  });

  it('a late start keeps the existing #934 reading', () => {
    expect(periodEdge(every(9, 437, 539), AM.start, AM.end, 77)).toEqual({ from: 437, every: 9 });
  });
});

// CIV-3135 (Ryan, 2026-11-28, "1"): a slow start carries the wait before it, so the card reads "every 32 min, then every 17 from 4:37 PM".
describe('slow start keeps the wait before it (CIV-3135)', () => {
  const PM = { start: 15 * 60, end: 19 * 60 };
  const at437 = 16 * 60 + 37;
  it('the pipeline marks a slow start with the wait before it, and a late start with none', () => {
    // Every 35 or so from 3:00, then every 17 from 4:37 to the end of the peak.
    const times = [900, 935, 970, at437, ...Array.from({ length: 8 }, (_, i) => at437 + 17 * (i + 1))].filter(t => t < PM.end);
    const value = Math.ceil(Math.max(...times.slice(1, 4).map((t, i) => t - times[i])));
    expect(slowStartEdge(times, PM.start, PM.end, value)).toMatchObject({ from: at437, before: value });
    const late = Array.from({ length: 8 }, (_, i) => at437 + 17 * i);
    expect(periodEdge(late, PM.start, PM.end, at437 - PM.start)).not.toHaveProperty('before');
  });
});

// CIV-4372 tuning: a ragged but steady run (no gap over 2x its typical gap) reads "every N from <time>", where the steady
// run begins, N never the wait to the period's end. Departures read at the measuring stop (GTFS, 2026-12-10).
describe('slow start, ragged run fallback (CIV-4372)', () => {
  const at = (v: { t: number[]; start: number; end: number }, value: number) => {
    return slowStartEdge(v.t, v.start, v.end, value);
  };
  it('TransLink 99 weekday AM reads every 6 from 7:12', () => {
    expect(at({"t": [383, 399, 405, 424, 432, 437, 442, 448, 450, 455, 460, 463, 464, 470, 473, 476, 482, 486, 489, 493, 496, 499, 502, 505, 509, 514, 517, 519, 522, 524, 527, 530, 533, 536], "start": 360, "end": 540}, 23)).toMatchObject({from: 432, every: 6});
  });

  it('OC Transpo 6 weekday PM reads every 14 from 16:34', () => {
    expect(at({"t": [912, 950, 968, 994, 1006, 1018, 1023, 1031, 1045, 1052, 1062, 1068, 1075, 1084, 1089, 1095, 1102, 1114, 1121, 1129], "start": 900, "end": 1140}, 38)).toMatchObject({from: 994, every: 14});
  });

  it('OC Transpo 7 Saturday midday reads every 12 from 12:28, not the hidden faster half', () => {
    expect(at({"t": [545, 575, 604, 628, 652, 676, 700, 724, 748, 760, 772, 784, 796, 808, 820, 832, 844, 855, 867, 879, 891], "start": 540, "end": 900}, 30)).toMatchObject({from: 748, every: 12});
  });

  it('TTC 51 Sunday AM reads every 12 from 7:52', () => {
    expect(at({"t": [370, 400, 430, 451, 472, 483, 495, 507, 519, 531], "start": 360, "end": 540}, 30)).toMatchObject({from: 472, every: 12});
  });

  it('TriMet 47 weekday AM keeps no reading: its 31 is the wait to the period\'s end', () => {
    expect(at({"t": [396, 409, 422, 438, 457, 469, 480, 497, 510], "start": 360, "end": 540}, 33)).toBeNull();
  });

  it('RTD 120X Saturday midday starts at its every-30 run (60, 30, 30, 30), not at the 60', () => {
    const edge = at({ t: [666, 726, 786, 816, 846, 876], start: 540, end: 900 }, 126);
    expect(edge).toMatchObject({ from: 786, every: 30 });
  });
});

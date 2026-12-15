import { describe, expect, it } from 'vitest';
import type { LiveV3 } from '../../../../../shared/liveDashboard';
import { patternRunTimeRows, placeRowLabels, rowPercent, runTimeRowScale, runTimeRows } from '../sections/runTimeRows';

const fig = (n: number, s: number, t: number, p: number) => ({ n, scheduledMin: s, typicalMin: t, p90Min: p, overMin: t - s });
const stretch = (from: string, to: string, stops: number) => ({ fromStopId: from, toStopId: to, fromName: from, toName: to, stops, fullRoute: false, mainPatternTrips: 100, trips: 100 });
const v3 = {
  runningTime: {
    stretch: { '0': stretch('A', 'B', 20), '1': stretch('C', 'D', 18) },
    branches: { '0': [
      { fromStopId: 'A', toStopId: 'Z', fromName: 'A', toName: 'Z', stops: 38, all: fig(500, 56, 52, 59), byHour: [] },
      { fromStopId: 'A', toStopId: 'Y', fromName: 'A', toName: 'Y', stops: 30, all: fig(12, 40, 41, 44), byHour: [] },
    ] },
    bands: { all: { '0': fig(900, 34, 31, 37), '1': fig(800, 20, 21, 25) } },
    byHour: {},
  },
} as unknown as LiveV3;
const nice = (n: string) => n;

describe('runTimeRows', () => {
  it('puts the main stretch first, then the longer patterns, labelled From → To · N stops', () => {
    const r = runTimeRows(v3, 'all', [0, 1], nice);
    expect(r[0].map(x => x.label)).toEqual(['A → B · 20 stops', 'A → Z · 38 stops', 'A → Y · 30 stops']);
    expect(r[0][0].main).toBe(true);
    expect(r[1].map(x => x.label)).toEqual(['C → D · 18 stops']);
  });
  it('shares one scale across every row of both directions', () => {
    const rows = Object.values(runTimeRows(v3, 'all', [0, 1], nice)).flat();
    const scale = runTimeRowScale(rows);
    expect(scale).toEqual({ min: 15, max: 60 });
    expect(rowPercent(15, scale)).toBe(0);
    expect(rowPercent(60, scale)).toBe(100);
    // the same minutes land on the same place in either direction
    expect(rowPercent(21, scale)).toBe(rowPercent(21, scale));
  });
  it('leaves out what the file lacks instead of inventing it', () => {
    const w = { ...v3, runningTime: { ...v3.runningTime!, bands: { all: { '0': { n: 900, scheduledMin: 34, typicalMin: 31, overMin: -3 }, '1': null } } } } as unknown as LiveV3;
    const r = runTimeRows(w, 'all', [0, 1], nice);
    expect(r[0][0].figures).toBe('scheduled 34 min · usually 31 (900 trips)');
    expect(r[1][0].thin).toBe(true);
    expect(r[1][0].typical).toBeUndefined();
  });
  it('flags a pattern with fewer than 30 trips and keeps it out of the scale when it is the main stretch', () => {
    const r = runTimeRows(v3, 'all', [0], nice);
    expect(r[0][2].thin).toBe(true);
    const thinMain = runTimeRowScale([{ ...r[0][0], thin: true, typical: 500 }]);
    expect(thinMain).toEqual({ min: 0, max: 10 });
  });
});

describe('placeRowLabels', () => {
  const scale = { min: 20, max: 60 };
  const W = 300, INSET = 6;
  const boxOf = (l: { text: string; left: number }) => [l.left, l.left + l.text.length * 7] as const;

  it('puts the usual above the line and the timetable below it, so two close numbers never meet', () => {
    const r = placeRowLabels({ typical: 31, scheduled: 31.4 }, scale, W, INSET);
    expect(r.find(l => l.id === 'usual')!.lane).toBe('above');
    expect(r.find(l => l.id === 'scheduled')!.lane).toBe('below');
  });
  it('keeps every label inside the box', () => {
    for (const row of [{ typical: 21, scheduled: 20.5 }, { typical: 58, scheduled: 59 }, { typical: 40, scheduled: 40 }]) {
      const r = placeRowLabels(row, scale, 120, INSET);
      for (const l of r) { const [a, b] = boxOf(l); expect(a).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(120); }
    }
  });
  it('adds the unit to every number', () => {
    const r = placeRowLabels({ typical: 31, scheduled: 34 }, scale, W, INSET, undefined, ' min');
    expect(r.map(l => l.text).sort()).toEqual(['31 min', '34 min']);
  });
  it('shows only the usual and the timetable, and nothing before the width is known', () => {
    expect(placeRowLabels({ typical: 31, scheduled: 34 }, scale, W, INSET).map(l => l.id)).toEqual(['usual', 'scheduled']);
    expect(placeRowLabels({ typical: 31, scheduled: 34 }, scale, 0, INSET)).toEqual([]);
  });
});

describe('runTimeRows figures', () => {
  it('begin with the direction, which the page shows once in its heading', () => {
    const w = { ...v3, directionLabels: { '0': 'Westbound', '1': 'Eastbound' } } as unknown as LiveV3;
    expect(runTimeRows(w, 'all', [0], nice)[0][0].figures).toBe('Westbound: scheduled 34 min · usually 31 (900 trips)');
  });
});

describe('patternRunTimeRows (CIV-945)', () => {
  const p = (kind: 'main' | 'shortTurn' | 'branch', from: string, to: string, stops: number, n: number, t: number) => ({ kind, fromStopId: from, toStopId: to, fromName: from, toName: to, stops, patternStops: stops, fullPattern: true, all: fig(n, t, t, t + 3), bands: { all: fig(n, t, t, t + 3) }, byHour: [] });
  const withPatterns = { directionLabels: { '0': 'Southbound' }, runningTime: { patterns: { '0': [p('main', 'A', 'U', 17, 500, 27), p('shortTurn', 'A', 'Q', 13, 160, 23)] }, bands: { all: {} }, byHour: {} } } as unknown as LiveV3;
  it('gives one row per pattern, the main pattern first, each labelled with its kind and ends, the stops in the hover', () => {
    const rows = patternRunTimeRows(withPatterns, 'all', 0, nice)!;
    expect(rows.map(r => r.label)).toEqual(['Main: A → U', 'Turns back early: A → Q']);
    expect(rows.map(r => r.main)).toEqual([true, false]);
    expect(rows[1].typical).toBe(23);
    expect(rows[0].figures).toMatch(/^Southbound: 17 stops, /);
  });
  it('says in the hover how much of a trimmed pattern is timed', () => {
    const trimmed = { ...withPatterns, runningTime: { ...withPatterns.runningTime, patterns: { '0': [{ ...p('main', 'Q', 'S', 13, 500, 22), patternStops: 18, fullPattern: false }] } } } as unknown as LiveV3;
    const [row] = patternRunTimeRows(trimmed, 'all', 0, nice)!;
    expect(row.label).toBe('Main: Q → S');
    expect(row.figures).toMatch(/^Southbound: 13 of 18 stops, /);
  });
  it('leaves out a trimmed main row no longer than a short turn', () => {
    const tunnel = { ...withPatterns, runningTime: { ...withPatterns.runningTime, patterns: { '0': [{ ...p('main', 'Q', 'S', 13, 500, 22), patternStops: 18, fullPattern: false }, { ...p('shortTurn', 'L', 'S', 13, 300, 23), patternStops: 14, fullPattern: false }] } } } as unknown as LiveV3;
    expect(patternRunTimeRows(tunnel, 'all', 0, nice)!.map(r => r.label)).toEqual(['Turns back early: L → S']);
  });
  it('is null for an older file', () => {
    expect(patternRunTimeRows(v3, 'all', 0, nice)).toBeNull();
  });
});

/**
 * CIV-5967 (Ryan, 2026-12-15: "The MCP could reply with Starts at X Then every X minutes from X to X"): the MCP leads with the
 * schedule in plain words, both times named; the map's figure comes last, in `map`. CIV-5934: a list row's map carries the meaning.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { headwayPeriodShape, headwayScheduleLine } from '../shared/headwayText';
import { timeRange } from '../shared/timeText';
import { periodEdgeText } from '../shared/periodEdgeWords';
import { cardPeriodFor } from './atlasData/cardLines';
import { scheduleRow } from './atlasData/figures';

const am = (text: string, first = false) => headwayScheduleLine(text, '6 AM', '9 AM', first);
const PINS = join(import.meta.dirname, 'gate', 'pins');

describe('the schedule line (CIV-5967)', () => {
  it('names both times for every form the shared words take', () => {
    expect(am(headwayPeriodShape({ every: 15 }))).toBe('Every 15 min from 6 AM to 9 AM');
    expect(am('every 6–24 min')).toBe('Every 6–24 min from 6 AM to 9 AM');
    expect(am(headwayPeriodShape({ every: 9, from: '7:17 AM' }))).toBe('Every 9 min from 7:17 AM to 9 AM');
    expect(am(headwayPeriodShape({ every: 30, until: '8:20 AM' }))).toBe('Every 30 min from 6 AM to 8:20 AM');
    expect(am(headwayPeriodShape({ every: 30, from: '7 AM', until: '8:20 AM' }))).toBe('Every 30 min from 7 AM to 8:20 AM');
    expect(am(headwayPeriodShape({ every: 15, until: '8 AM', then: 30 }))).toBe('Every 15 min from 6 AM to 8 AM, then every 30 min to 9 AM');
    expect(am(headwayPeriodShape({ every: 15, until: '8 AM', then: 25, thenGap: 37 }))).toBe('Every 15 min from 6 AM to 8 AM, then every 25 min to 9 AM, with one 37 min gap');
    expect(am(headwayPeriodShape({ every: 17, from: '7:30 AM', before: 32 }))).toBe('Every 32 min from 6 AM, then every 17 min from 7:30 AM to 9 AM');
    expect(am(headwayPeriodShape({ every: 15, gap: 26 }))).toBe('Every 15 min from 6 AM to 9 AM, with one 26 min gap');
  });

  it('keeps a range of end times, never both the part of the day\'s end and the range (TTC 505 Saturday Late)', () => {
    const late = (text: string) => headwayScheduleLine(text, '11 PM', '2 AM');
    expect(late(`every 8 min until ${timeRange(25 * 60 + 19, 25 * 60 + 22)}`)).toBe(`Every 8 min from 11 PM until ${timeRange(25 * 60 + 19, 25 * 60 + 22)}`);
    expect(late(`every 8 min until ${timeRange(23 * 60 + 50, 24 * 60 + 5)}`)).toBe(`Every 8 min from 11 PM until ${timeRange(23 * 60 + 50, 24 * 60 + 5)}`);
    // A list's own words keep "min" in the second part (HSR 3); GO 41's slower part has no time of its own.
    expect(am('every 30 min, then every 15 min from 6:29 AM')).toBe('Every 30 min from 6 AM, then every 15 min from 6:29 AM to 9 AM');
    expect(late('every 25–35 min, then every 55 min')).toBe('Every 25–35 min, then every 55 min, from 11 PM to 2 AM');
    // Words of no known form are left alone, never half-read.
    expect(late('every 8 min until late')).toBe('every 8 min until late');
  });

  it('says "Starts at" only for the direction\'s first bus of the day, "At" otherwise (Spokane 25)', () => {
    const words = periodEdgeText({ from: 398, before: 38, every: 15 });
    expect(am(words)).toBe('At 6 AM, then every 15 min from 6:38 AM to 9 AM');
    expect(am(words, true)).toBe('Starts at 6 AM, then every 15 min from 6:38 AM to 9 AM');
  });

  it('route_frequency reads the first bus of the day from the route\'s own hours', () => {
    const fixture = JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures/ttc-29-weekday.json'), 'utf8')) as { features: Array<{ properties: Record<string, unknown> }> };
    const edge = { amPeak: { from: 398, before: 38, every: 15 } };
    const schedule = (first: number, departuresByHour: Record<string, number>) => {
      const rows = fixture.features.map(f => ({ ...f.properties, departuresByHour, headwayByPeriod: { amPeak: 38 }, rowPeriodEdge: edge, rowMeasuringStopEdge: edge,
        stretchMeta: { main: { ...(f.properties.stretchMeta as { main: object }).main, span: { first, last: 1500 }, departuresByHour, period: { amPeak: 38 } }, tails: [] }, stretchPeriodEdge: { amPeak: { stretch: 'main', ...edge.amPeak } } }));
      return cardPeriodFor({ rows } as unknown as Parameters<typeof cardPeriodFor>[0], 'amPeak').schedule;
    };
    expect(schedule(360, { 6: 3, 7: 4, 8: 4 })).toBe('Starts at 6 AM, then every 15 min from 6:38 AM to 9 AM');
    // Spokane 25: the day's first trip is 4:48 AM.
    expect(schedule(288, { 4: 1, 5: 2, 6: 3 })).toBe('At 6 AM, then every 15 min from 6:38 AM to 9 AM');
    // An hour before the span's first counts a trip: never called the day's first.
    expect(schedule(360, { 5: 1, 6: 3 })).toBe('At 6 AM, then every 15 min from 6:38 AM to 9 AM');
  });

  it('leaves words with no spacing as they are', () => {
    for (const t of ['Irregular', 'no service', '2 trips from 8–11 PM', 'some trips (3), but no regular frequency']) expect(am(t)).toBe(t);
  });
});

describe('answers lead with the schedule, never the map\'s figure (CIV-5967)', () => {
  it('a list row gives its schedule, then the map\'s figure with its meaning (CIV-5934)', () => {
    const row = scheduleRow({ shown: 'every 8 min', waitMinutes: 4, meaning: 'why', warning: 'both' }, 'amPeak');
    expect(Object.keys(row)).toEqual(['schedule', 'map']);
    expect(row.schedule).toBe('Every 8 min from 6 AM to 9 AM');
    expect(row.map).toEqual({ shown: 'every 8 min', waitMinutes: 4, meaning: 'why', warning: 'both' });
  });

  it('no pinned answer has shown, waitMinutes, filter or a grade outside a map block', () => {
    const bad: string[] = [];
    for (const file of readdirSync(PINS)) {
      const text = readFileSync(join(PINS, file), 'utf8');
      const at = text.indexOf('{');
      let json: unknown;
      try { json = JSON.parse(text.slice(at)); } catch { continue; }
      const walk = (v: unknown, path: string) => {
        if (Array.isArray(v)) return v.forEach(x => walk(x, path));
        if (!v || typeof v !== 'object') return;
        const o = v as Record<string, unknown>;
        if ('map' in o && 'schedule' in o && Object.keys(o).indexOf('schedule') > Object.keys(o).indexOf('map')) bad.push(`${file} ${path}: map before schedule`);
        for (const [k, x] of Object.entries(o)) {
          if (k === 'map') continue;
          if (k === 'waitMinutes' || k === 'filter' || (k === 'shown' && 'waitMinutes' in o)) bad.push(`${file} ${path}.${k}`);
          if (k === 'meaning' && typeof x === 'string' && x.includes('Atlas grades')) bad.push(`${file} ${path}.${k}`);
          walk(x, `${path}.${k}`);
        }
      };
      walk(json, '');
    }
    // schedule_changes compares two grades by design, with the waits behind them.
    expect(bad.filter(b => !b.startsWith('changes-'))).toEqual([]);
  });
});

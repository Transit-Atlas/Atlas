/**
 * Atlas-Internal#1569 (CIV-5096): TTC 29 and 929 southbound at Dufferin Station leave in pairs 1 or 2 minutes apart about
 * every 8 minutes, so 91 trips 9 AM–3 PM merge to 68 departures read every 7. A reader divided 6 hours by 68 (every 5);
 * the reading now says why that division gives a shorter wait, and only where it does.
 */
import { describe, expect, it } from 'vitest';
import { combinedReading } from './tripData';
import { closePairs, departureMerge } from '../shared/combinedService';
import { MCP_ANSWER_NOTES } from './answerNotes';

// The raw GTFS's first pairs at stop 2013 (29 then 929), repeated over the Midday window.
const START = 540, END = 900;
const dufferin: number[] = [];
for (let t = START + 2, i = 0; t < END; t += i % 2 ? 9 : 7, i++) dufferin.push(t, t + (i % 2 ? 2 : 1));

describe('#1569: departures in close pairs', () => {
  it('counts the pairs kept 2 minutes apart beside the ones merged within a minute', () => {
    const m = departureMerge(dufferin, START, END);
    expect(m.withinAMinute).toBeGreaterThan(0);
    expect(closePairs(dufferin, START, END)).toBeGreaterThan(0);
    expect(m.trips - m.sameMinute - m.withinAMinute).toBe(m.departures);
  });
  it('notes the pairs where hours ÷ departures reads shorter than the wait', () => {
    const r = combinedReading(dufferin, START, END);
    expect(r.every).toBe('every 7 min');
    expect(Math.round((END - START) / r.departures)).toBeLessThan(7);
    expect(r.note).toBe(MCP_ANSWER_NOTES.closePairs);
  });
  it('says nothing for even service or pairs a minute apart', () => {
    const even = Array.from({ length: 36 }, (_, i) => START + i * 10);
    expect(combinedReading(even, START, END).note).toBeUndefined();
    const oneMinute = even.flatMap(t => [t, t + 1]);
    expect(combinedReading(oneMinute, START, END).note).toBeUndefined();
  });
});

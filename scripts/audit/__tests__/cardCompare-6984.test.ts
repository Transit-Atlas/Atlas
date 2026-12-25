import { describe, expect, it } from 'vitest';
import { compareOutputs, emptyTally, excerpt, failures, mergeTallies, stable, type Line } from '../card-compare/diffOutputs';
import { refusedQuestion, samplePlaces, sampleStops } from '../card-compare/mcpOutputs';
import { MCP_ANSWER_NOTES } from '../../../mcp/answerNotes';

const run = (base: Line[], change: Line[]) => { const t = emptyTally(); compareOutputs(t, 'agency', base, change); return t; };
const row: Line = ['card rows', 'route 1|Weekday|midday', 'every 10 min'];

describe('CIV-6984: card-compare', () => {
  it('passes only when every asked kind compared something and nothing differed', () => {
    const same = run([row], [row]);
    expect(failures(same, ['card rows'], [])).toEqual([]);
    expect(failures(same, ['card rows', 'mcp'], [])).toEqual(['mcp: nothing was compared']);
    expect(failures(same, ['card rows'], ['ttc (a side failed)'])).toHaveLength(1);
  });

  it('counts a changed value, and a value only one side has', () => {
    expect(run([row], [['card rows', row[1], 'every 12 min']]).changed['card rows']).toBe(1);
    expect(run([row], []).changed['card rows']).toBe(1);
    expect(run([], [row]).changed['card rows']).toBe(1);
  });

  it('never lets a second value under one key hide behind the first', () => {
    expect(run([row, ['card rows', row[1], 'every 20 min']], [row]).changed['card rows']).toBe(1);
  });

  it('fails an output neither side could work out', () => {
    const broken: Line = ['card rows', 'k', 'ERROR x is not a function'];
    expect(failures(run([broken], [broken]), ['card rows'], [])).toEqual(['1 outputs could not be worked out on one side or both']);
  });

  it('adds parts of a run together', () => {
    const t = mergeTallies([run([row], []), run([row], [row])]);
    expect(t.compared['card rows']).toBe(2);
    expect(t.changed['card rows']).toBe(1);
    expect(t.examples).toHaveLength(1);
  });

  it('prints the same reading the same way whatever its key order, and shows where two differ', () => {
    expect(stable({ b: 1, a: [{ d: 2, c: undefined }] })).toBe(stable({ a: [{ d: 2 }], b: 1 }));
    expect(excerpt(`${'x'.repeat(100)}5`, `${'x'.repeat(100)}6`)).toEqual([`${'x'.repeat(40)}5`, `${'x'.repeat(40)}6`]);
  });

  it('asks stop_frequency at the first, middle and last stop of each longest pattern', () => {
    const f = (stopOrder: string[]) => ({ properties: { routeId: '1', routeShortName: '1', day: 'Weekday', stopOrder } });
    expect(sampleStops([f(['a', 'b']), f(['a', 'b', 'c', 'd'])]).get('1|Weekday')).toEqual({ route: '1', stops: ['a', 'c', 'd'] });
  });
  it('a question a tool turns down for its words is not an answer', () => {
    expect(refusedQuestion(MCP_ANSWER_NOTES.badArgument('period', 'amPeak', 'one of AM peak, Midday'))).toBe(true);
    expect(refusedQuestion('Give ends_before, ends_after or starts_after as a clock time, such as "22:00".')).toBe(true);
    expect(refusedQuestion('{"agency": "TTC", "routes": []}')).toBe(false);
  });
  it('asks routes_near at stop names spread over the list', () => {
    const stop = (n: number) => ({ properties: { stopId: String(n), stopName: `Stop ${String(n).padStart(2, '0')}` } });
    expect(samplePlaces(Array.from({ length: 10 }, (_, n) => stop(n)))).toEqual(['Stop 00', 'Stop 02', 'Stop 04', 'Stop 06', 'Stop 08']);
    expect(samplePlaces([stop(1), stop(1)])).toEqual(['Stop 01']);
  });
});

import { describe, expect, it } from 'vitest';
import { mcnemar, pack, score, wilson } from './blindRound';

const row = (id: string, model: string, stop_reason = 'end_turn') => ({ id, model, answer: `${model} says`, tool_calls: [], stop_reason });

describe('CIV-4963 blind grading', () => {
  it('hides model names, labels per question and keeps the key apart', () => {
    const qs = [{ id: 'Q1', question: 'q1?' }, { id: 'Q2', question: 'q2?' }];
    const { blind, key } = pack(qs, [[row('Q1', 'm1'), row('Q2', 'm1')], [row('Q1', 'm2'), row('Q2', 'm2')], [row('Q1', 'm3'), row('Q2', 'm3')]]);
    expect(JSON.stringify(blind)).not.toMatch(/"model"/);
    expect(Object.values(key.Q1).sort()).toEqual(['m1', 'm2', 'm3']);
    expect(pack(qs, [[row('Q1', 'm1')], [row('Q1', 'm2')]]).key).toEqual(pack(qs, [[row('Q1', 'm1')], [row('Q1', 'm2')]]).key);
  });
  it('leaves errors and refusals ungraded', () => {
    const { key, ungraded } = pack([{ id: 'Q1', question: 'q' }], [[row('Q1', 'm1', 'error')], [row('Q1', 'm2')]]);
    expect(Object.values(key.Q1)).toEqual(['m2']);
    expect(ungraded).toEqual([{ id: 'Q1', model: 'm1', stop_reason: 'error' }]);
  });
  it('scores with Wilson intervals, paired McNemar and a disagreement list', () => {
    expect(wilson(25, 50)[0]).toBeCloseTo(0.366, 2);
    expect(mcnemar(0, 6)).toBeCloseTo(0.03125, 5);
    expect(mcnemar(3, 3)).toBe(1);
    const key = { Q1: { A: 'm1', B: 'm2' }, Q2: { A: 'm2', B: 'm1' } };
    const out = score(key, [{ id: 'Q1', label: 'A', grade: 'correct' }, { id: 'Q1', label: 'B', grade: 'wrong_figure' }, { id: 'Q2', label: 'A', grade: 'correct' }, { id: 'Q2', label: 'B', grade: 'correct' }]);
    expect(out.perModel.map(m => [m.model, m.correct])).toEqual([['m1', 2], ['m2', 1]]);
    expect(out.disagree).toEqual([{ id: 'Q1', m1: 'correct', m2: 'wrong_figure' }]);
  });
});

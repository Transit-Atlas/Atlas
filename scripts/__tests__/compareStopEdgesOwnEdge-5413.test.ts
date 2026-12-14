// CIV-5413: the dry-run compare crashed on a stop-edges row with an ownEdge on both sides (".join is not a function"); it now
// counts an ownEdge change like any other entry.
import { describe, expect, it } from 'vitest';
import { diffStopEdges } from '../audit/compare-dry-runs';

describe('diffStopEdges reads ownEdge entries (CIV-5413)', () => {
  it('counts a changed ownEdge and an unchanged span without crashing', () => {
    const base = { edges: { H: { r1: { evening: [1140, 1380, 7], ownEdge: { late: { until: 1400, every: 30 } } } } } };
    const change = { edges: { H: { r1: { evening: [1140, 1380, 7], ownEdge: { late: { until: 1400, every: 30 }, evening: { until: 1250, every: 31, then: 60 } } } } } };
    const d = diffStopEdges('oc', base, change);
    expect(d).toHaveLength(1);
    expect(d[0].where).toBe('stop H');
    expect(diffStopEdges('oc', base, base)).toEqual([]);
  });
});

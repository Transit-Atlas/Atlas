// CIV-5480: the release gate held ESTA's renamed lines as lost for 5 days. Route 76755 went from "Purple" to "Purple Line"
// with the same route id and 42 trips; all 6 "lost" ESTA lines were renames like it. A line whose route id carries over to a
// new line is a rename, reported and passed, whatever its name.
import { describe, expect, it } from 'vitest';
import { evaluateAgency, lostLines, type ArtifactSummary } from '../releaseDiff.js';

const TODAY = '20261213';
const summary = (lines: Record<string, string[]>): ArtifactSummary => ({
  counts: { stops: 300, stopPoints: 300, routes: Object.keys(lines).length, lines: Object.keys(lines).length },
  modes: ['Bus'], contentHash: Object.keys(lines).join(), routeSignatures: Object.keys(lines).map(l => `${l}|0,0|1,1`),
  lineRouteIds: lines,
  weekdayHeadways: {}, weekdayTiers: {}, weekdayDirectionHeadway: {}, centroid: null,
});

describe('a renamed line is matched by route id (CIV-5480)', () => {
  const live = summary({ Purple: ['76755'], Green: ['76751'], Red: ['76752'] });
  const next = summary({ 'Purple Line': ['76755'], 'Green Line': ['76751'], 'Red Line': ['76752'] });

  it('ESTA 76755: "Purple" to "Purple Line" is a rename, not a lost line', () => {
    const lost = lostLines(live, next);
    expect(lost.map(l => l.pass)).toEqual(['renamed', 'renamed', 'renamed']);
    expect(lost.find(l => l.line === 'Purple')?.text).toBe('Purple renamed Purple Line (same route id 76755)');
  });

  it('holds nothing for the release', () => {
    const flags = evaluateAgency({ slug: 'esta', live, next, allowMissingLive: false }, [], TODAY);
    expect(flags.some(f => f.flag === 'line-lost' && f.level === 'red')).toBe(false);
  });

  it('a line whose route id is gone is still lost', () => {
    const lost = lostLines(live, summary({ 'Purple Line': ['76755'], 'Green Line': ['76751'] }));
    expect(lost.find(l => l.line === 'Red')?.pass).toBeUndefined();
  });
});

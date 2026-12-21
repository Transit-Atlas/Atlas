import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-6645 (#1781, #1793, #1810-#1813): 504 answers kept missing route_now's counts, stretches and vehicle notes, which sat
// under about 70 stop names per direction. The answer's order puts them first; this reads it in the handler's source.
describe("route_now puts what an answer must carry ahead of its stop lists", () => {
  const src = readFileSync('mcp/liveNowTools.ts', 'utf8');
  const body = src.slice(src.indexOf('route_now: async'));

  it('opens with each direction\'s counts, then the vehicle notes, then the directions', () => {
    const summary = body.indexOf('readingSummary: r.directions.map');
    const notes = body.indexOf('...routeNowVehicleNotes(wheres)');
    const dirs = body.indexOf('directions: r.directions.map');
    expect(summary).toBeGreaterThan(0);
    expect(summary).toBeLessThan(notes);
    expect(notes).toBeLessThan(dirs);
    expect(body.slice(summary, notes)).toMatch(/bunchedStretches: d\.bunchedNow\.length, gappedStretches: d\.gappedNow\.length, noneSeenStretches: d\.noneSeen\.length/);
  });

  it('gives each direction its vehicles and stretches before its stops in order', () => {
    const dir = body.slice(body.indexOf('directions: r.directions.map'));
    const line = dir.slice(0, dir.indexOf('\n'));
    for (const k of ['vehiclesWhere', 'bunchedNow', 'gappedNow', 'noneSeen']) expect(line.indexOf(k)).toBeLessThan(line.indexOf('directionStopsInOrder(own)'));
    expect(line.indexOf('directionStopsInOrder(own)')).toBeLessThan(line.indexOf('otherPatternStops'));
  });

  it('defines the summary for the assistant', () => {
    expect(src).toMatch(/readingSummary: "Each direction's counts now/);
  });
});

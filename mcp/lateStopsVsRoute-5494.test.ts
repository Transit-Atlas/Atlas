/**
 * CIV-5494 (Atlas-Internal#1704, planner sim PS16 on SF Muni): route_reliability gave late stops at 70-76% beside the
 * route's 14-28% with nothing explaining it. The route counts each trip as it leaves its first stop; a late stop counts
 * departures at that stop, and the listed ones are the highest. The answer now says so wherever it lists late stops.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

describe('route_reliability explains a late stop share beside the route share (CIV-5494)', () => {
  it('names both measures and the selection', () => {
    expect(MCP_ANSWER_NOTES.lateStopsVsRoute).toMatch(/share of departures late at that stop/);
    expect(MCP_ANSWER_NOTES.lateStopsVsRoute).toMatch(/counts each trip once, as it leaves its first stop/);
    expect(MCP_ANSWER_NOTES.lateStopsVsRoute).toMatch(/stops where that share is highest/);
  });
  it('is given wherever a part of the day lists late stops', () => {
    const src = readFileSync(join(import.meta.dirname, 'liveTools.ts'), 'utf8');
    expect(src).toContain('lateStops?.length) ? { lateStopsVsRoute: MCP_ANSWER_NOTES.lateStopsVsRoute } : {})');
  });
});

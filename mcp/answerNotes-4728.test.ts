import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import './standardsNotes';
import './todayNotes';
import './zoneNotes';
import { PAGE_NAMES } from '../shared/pageNames';

// CIV-4728: the MCP notes read right for one route (W2), name Live one way (W4) and say the in-service note plainly (W3).
describe('MCP answer notes (CIV-4728)', () => {
  it('W2: one route reads as one route, never "these routes"', () => {
    // CIV-4500's wording (on main first) lists no routes, so it reads right for one; it names Live by the shared name.
    expect(MCP_ANSWER_NOTES.liveRoutesOnly({ name: 'Kingston Transit' }, '12')).toBe(`${PAGE_NAMES.liveProduct} doesn't record "12" for Kingston Transit, so Atlas has no figures for how it ran; say so. routesWithFigures lists the routes with figures; limits lists every route ${PAGE_NAMES.liveProduct} records.`);
    expect(MCP_ANSWER_NOTES.speedRoutesOnly({ name: 'Kingston Transit' }, '12', 1)).toBe('Atlas has speed figures for Kingston Transit on one route only, listed in routesWithFigures; "12" is not it. Say so and give that route.');
  });

  it('W4: notes name Live only by its shared product name', () => {
    const src = readFileSync('mcp/answerNotes.ts', 'utf8') + readFileSync('mcp/standardsNotes.ts', 'utf8') + readFileSync('mcp/todayNotes.ts', 'utf8') + readFileSync('mcp/zoneNotes.ts', 'utf8');
    expect(src).not.toMatch(/Atlas Live|Live data|live arrivals|live predictions|Live figures for/);
  });

  it('W3: the in-service note has no planner jargon', () => {
    expect(MCP_ANSWER_NOTES.inService).not.toMatch(/revenue|layover|garage/i);
  });
});

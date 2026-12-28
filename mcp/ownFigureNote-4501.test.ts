import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-4501 (CIV-4418 rounds 1-2): B6 summed Kingston's groups, F44 said "6 to 8 times as often", P17 "about a 3-minute
// walk" and M6 "TTC ≈ the next six combined", each as Atlas's figure. The tools those came from say what Atlas gives and
// that anything worked out from it is the assistant's own.
describe('the tools say an own sum, ratio or walking time is the assistant\'s (CIV-4501)', () => {
  it('the note names what Atlas gives and asks for "by my count"', () => {
    const note = MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureNear);
    expect(note).toMatch(/^Atlas gives distances in metres, not walking times\. /);
    expect(note).toContain('by my count');
    expect(note).toContain("never as Atlas's figure");
  });

  it('rank_agencies, compare_agencies, route_frequency and routes_near carry it', () => {
    const tools = readFileSync('mcp/tools.ts', 'utf8') + readFileSync('mcp/nearTools.ts', 'utf8');
    expect(tools.match(/ownFigure\(MCP_ANSWER_NOTES\.ownFigureAgencies\)/g)).toHaveLength(2);
    expect(tools).toContain('ownFiguresNote: MCP_ANSWER_NOTES.ownFigure(MCP_ANSWER_NOTES.ownFigureRoutes)');
    expect(tools.match(/\.\.\.res, (routes, scheduleNote: MCP_ANSWER_NOTES\.nearScheduleWholeRoute, )?ownFiguresNote,/g)).toHaveLength(2);
  });
});

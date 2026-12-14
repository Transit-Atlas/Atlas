import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

// CIV-4539 (CIV-4418 round 2): answers left out facts the tools gave (OD1 the other zones, SP11 the routes with speeds)
// or never had (HD2 today's first and last trips). Each answer now leads with them or says to give them.
describe('answers carry what round 2 left out (CIV-4539)', () => {
  it('SP11: route_speed gives the count of routes with figures and asks for them', () => {
    expect(MCP_ANSWER_NOTES.speedRoutesOnly({ name: 'TTC' }, '29', 33)).toBe('Atlas has speed figures for TTC on 33 routes only, listed in routesWithFigures; "29" is not one of them. Say so and give the 33 routes.');
    expect(readFileSync('mcp/speedTools.ts', 'utf8')).toContain('routesWithFiguresCount: named.length');
  });

  it('OD1: the zone named for the place comes first and the note asks for the others', () => {
    expect(MCP_ANSWER_NOTES.namedZoneFirst('No stop matches.', 'West Glanbrook')).toContain('the one named "West Glanbrook"; the others are the agency\'s other on-demand zones. Give each one\'s name and hours too.');
    const src = readFileSync('mcp/onDemandTools.ts', 'utf8');
    expect(src).toContain('...allFor(MCP_ANSWER_NOTES.cantPlace(place, name))');
    expect(src).toContain('...allFor(MCP_ANSWER_NOTES.noPlaceZones)');
  });

  it('HD2: route_history gives today\'s first and last trips', () => {
    expect(MCP_ANSWER_NOTES.historyToday).toContain('first and last trips');
    expect((readFileSync('mcp/tools.ts', 'utf8') + readFileSync('mcp/routeSpanTools.ts', 'utf8'))).toContain('todaysService: today, todaysServiceNote: MCP_ANSWER_NOTES.historyToday');
  });
});

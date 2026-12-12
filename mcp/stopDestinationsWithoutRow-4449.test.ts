/**
 * CIV-4449 (Atlas-Internal#1366): RIPTA 20 at Elmwood & Reservoir listed Job Lot every 30 while the route's reading said every 15, and
 * nothing named the other trips' destinations. stop_frequency now names the destinations its reading counts that no row has.
 */
import { describe, expect, it } from 'vitest';
import { destinationsWithoutRow } from './tripData';
import { MCP_ANSWER_NOTES } from './answerNotes';

const routes = [{ destinations: [
  { towards: 'Job Lot (Elmwood Ave - Cranston)' },
  { towards: 'TF Green Airport via Elmwood Ave' },
  { towards: null },
] }];

describe('stop_frequency names destinations with no row (CIV-4449)', () => {
  it('lists the reading\'s destinations that no row names, once each', () => {
    const stops = [
      { towards: ['Job Lot (Elmwood Ave - Cranston)', 'New England Tech (Post Rd)', 'TF Green Airport via Elmwood Ave', 'Roger Williams Park'], starts: [400] },
      { towards: ['Roger Williams Park'], starts: [410] },
    ];
    expect(destinationsWithoutRow(routes, stops)).toEqual(['New England Tech (Post Rd)', 'Roger Williams Park']);
  });

  it('matches names the way stop names are matched, and lists nothing when every destination has a row', () => {
    const stops = [{ towards: ['job lot (elmwood ave - cranston)', 'TF Green Airport via Elmwood Ave', ''], starts: [400] }];
    expect(destinationsWithoutRow(routes, stops)).toEqual([]);
  });

  it('the note names them and says the reading counts every trip', () => {
    const note = MCP_ANSWER_NOTES.destinationsWithoutRow(['New England Tech (Post Rd)', 'Roger Williams Park']);
    expect(note).toContain('New England Tech (Post Rd), Roger Williams Park');
    expect(note).toContain('thisRoute counts every trip');
  });
});

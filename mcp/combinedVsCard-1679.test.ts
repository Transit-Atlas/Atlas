// #1679 (CIV-5368): combined_frequency read TTC 504 Spadina to Sumach "every 3 min" beside the route card's Shared stretch
// "every 5 min" with no word why. Where they differ, the answer names the card's figure and how far apart the trips come.
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { gapSpread } from './tripData';

describe('gapSpread', () => {
  it('gives the shortest and longest gap in the window, whole minutes', () => {
    // 2.5, 2.5, 5 min apart, as the 504's Distillery and Broadview trips at King and Spadina.
    expect(gapSpread([600, 602.5, 605, 610, 612.5, 615, 620], 600, 660)).toEqual({ shortest: 3, longest: 5 });
    expect(gapSpread([600, 700], 650, 660)).toBeNull();
  });
});

describe('combinedVsCard note', () => {
  const note = MCP_ANSWER_NOTES.combinedVsCard('504 — King', 'every 5 min', 'every 3 min', { shortest: 3, longest: 5 });
  it("gives the card's figure, this tool's and the gap range, and says neither is a mistake", () => {
    expect(note).toContain('every 5 min (its Shared stretch line)');
    expect(note).toContain('alone reads every 3 min');
    expect(note).toContain('3–5 min apart');
    expect(note).toMatch(/never one as the other's mistake/);
  });
  it('reads one figure when every gap is the same', () => {
    expect(MCP_ANSWER_NOTES.combinedVsCard('X', 'every 5 min', 'every 4 min', { shortest: 5, longest: 5 })).toContain('come 5 min apart');
  });
});

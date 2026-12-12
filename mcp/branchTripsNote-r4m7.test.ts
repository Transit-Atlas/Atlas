import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';

// Round 4 M7: an assistant added the Expo Line's five branch rows (454 trips) and set them against trip_time's 427 Waterfront
// to Metrotown trips. A row also counts trips ending short of its end stop (CIV-2233), so the rows overlap.
describe('route_frequency branch rows (round 4 M7)', () => {
  it("says the rows' trips overlap and points to trip_time for trips between two stops", () => {
    expect(MCP_ANSWER_NOTES.branches).toMatch(/do not add up to the route's trips/);
    expect(MCP_ANSWER_NOTES.branches).toMatch(/trip_time/);
  });
  it('is the note route_frequency gives beside its branches', () => {
    expect(readFileSync(join(import.meta.dirname, 'tools.ts'), 'utf8')).toMatch(/branchesNote: MCP_ANSWER_NOTES\.branches/);
  });
});

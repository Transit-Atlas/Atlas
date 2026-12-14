// #1678 (CIV-5336 Cursor round X31): route_bunching's startShare was read as the share of the route's gaps bunched. Its note
// says it covers only the direction's first stops (the shared baseline count) and points to the route's own share.
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { BASELINE_STOPS } from '../shared/rules/live';

describe('route_bunching startShare note (#1678)', () => {
  const note = MCP_ANSWER_NOTES.bunchingStart;
  it('says startShare is the first stops only, not the whole route, with the shared stop count', () => {
    expect(note).toContain(`first ${BASELINE_STOPS} stops`);
    expect(note).toMatch(/not the whole route/);
  });
  it("names the route's own share and says never to give startShare as it", () => {
    expect(note).toMatch(/badShare in thisWeek and lastWeek/);
    expect(note).toMatch(/never give startShare as the route's/);
  });
});

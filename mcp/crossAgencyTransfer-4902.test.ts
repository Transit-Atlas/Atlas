/**
 * CIV-4902 (round 5 P7): asked for the wait from the TTC subway to a MiWay bus at Kipling, the assistant gave MiWay's hours and
 * offered to look up frequencies. transfer_waits is one agency's; its description and route-not-found note now send a change to
 * another agency's routes to stop_frequency, with each route's frequency given unasked.
 */
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { TOOLS } from './toolDefs';

// CIV-5420: transfer_waits now reads a change to another agency itself (to_agency), so both point there instead.
describe('a change to another agency points to to_agency (CIV-4902 P7, CIV-5420)', () => {
  it('in the route-not-found note', () => expect(MCP_ANSWER_NOTES.transferRouteNotFound).toMatch(/call transfer_waits again with that agency as to_agency/));
  it("in transfer_waits' description", () => expect(TOOLS.find(t => t.name === 'transfer_waits')!.description).toMatch(/another agency's route, give that agency as to_agency/));
});

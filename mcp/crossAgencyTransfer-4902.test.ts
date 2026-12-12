/**
 * CIV-4902 (round 5 P7): asked for the wait from the TTC subway to a MiWay bus at Kipling, the assistant gave MiWay's hours and
 * offered to look up frequencies. transfer_waits is one agency's; its description and route-not-found note now send a change to
 * another agency's routes to stop_frequency, with each route's frequency given unasked.
 */
import { describe, expect, it } from 'vitest';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { TOOLS } from './toolDefs';

describe('a change to another agency points to stop_frequency (CIV-4902 P7)', () => {
  it('in the route-not-found note', () => expect(MCP_ANSWER_NOTES.transferRouteNotFound).toMatch(/call stop_frequency for that agency at the stop/));
  it("in transfer_waits' description", () => expect(TOOLS.find(t => t.name === 'transfer_waits')!.description).toMatch(/another agency's routes, call stop_frequency/));
});

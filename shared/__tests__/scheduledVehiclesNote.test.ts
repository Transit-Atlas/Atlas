// CIV-2016: Fleet's vehicles needed is Atlas's figure from the schedule, without the agency's spares. Fleet and the MCP's
// buses_needed say so with the same line.
import { describe, expect, it } from 'vitest';
import { scheduledVehiclesNote } from '../studioWording';
import { MCP_ANSWER_NOTES } from '../../mcp/answerNotes';

describe('scheduledVehiclesNote (CIV-2016)', () => {
  it('says the count is Atlas’s, from the schedule, without spares, in the mode’s word', () => {
    expect(scheduledVehiclesNote('trains')).toBe('Atlas counts these from the schedule, so they don’t include the agency’s spare trains.');
  });

  it('opens the MCP’s buses_needed note, so both say the same', () => {
    expect(MCP_ANSWER_NOTES.busesHowToRead('buses').startsWith(scheduledVehiclesNote('buses'))).toBe(true);
  });
});

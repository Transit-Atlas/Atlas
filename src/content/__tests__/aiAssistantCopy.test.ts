import { describe, expect, it } from 'vitest';
import { AI_ASSISTANT_COPY } from '../../../shared/noticeCopy';

// CIV-3254: the example is a dated quote of Atlas's answer, approved word for word. Its date is built by shared/dateText
// and its "every 10 minutes" is the answer's own wording (the style guard's one exemption for it, APPROVED_TEXT).
describe('AI assistant page example (CIV-3254)', () => {
  it('reads exactly as approved', () => {
    expect(AI_ASSISTANT_COPY.cards.example.text).toBe('Asked “How often does the 504 run on Sunday mornings?”, the answer said that the first trip leaves at 7:37 AM, and from 9 AM each branch runs every 10 minutes, with a streetcar every 5 minutes on the busiest part of the route, from the schedule valid through December 21, 2026.');
  });
});

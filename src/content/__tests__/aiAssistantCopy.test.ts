import { describe, expect, it } from 'vitest';
import { AI_ASSISTANT_COPY, mcpProductCopy } from '../../../shared/noticeCopy';

// CIV-5325 (Ryan, 2026-12-12, on the Ask card's quoted question and dated answer: "so fucking bad"): the MCP page's cards
// are short and plain: no quoted question, no "The answer said that", no schedule date.
describe('Atlas MCP page cards (CIV-5325)', () => {
  const cards = mcpProductCopy({ title: 'x', text: 'y' }, null).cards;
  it('quote no question or answer and carry no date', () => {
    for (const c of cards) {
      expect(c.text).not.toMatch(/[“”"]/);
      expect(c.text).not.toMatch(/answer said/i);
      expect(c.text).not.toMatch(/\b20\d\d\b|January|February|March|April|May|June|July|August|September|October|November|December/);
    }
  });
  it('the Ask card is two short sentences', () => {
    expect(AI_ASSISTANT_COPY.cards.ask.text.split(/(?<=\.) /)).toHaveLength(2);
  });
});

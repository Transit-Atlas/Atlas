import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_ASSISTANT_COPY, mcpProductCopy } from '../../../shared/noticeCopy';
import { AI_EXAMPLE_EXCHANGE } from '../../../shared/featureInventory';

// CIV-3254: the example is a dated quote of Atlas's answer, approved word for word. Its date is built by shared/dateText
// and its "every 10 minutes" is the answer's own wording (the style guard's one exemption for it, APPROVED_TEXT).
describe('AI assistant page example (CIV-3254)', () => {
  it('quotes the answer exactly as approved', () => {
    expect(AI_EXAMPLE_EXCHANGE.question).toBe('How often does the 504 run on Sunday mornings?');
    expect(AI_EXAMPLE_EXCHANGE.answer).toBe('The first trip leaves at 7:37 AM, and from 9 AM each branch runs every 10 minutes, with a streetcar every 5 minutes on the busiest part of the route, from the schedule valid through December 21, 2026.');
  });
});

// CIV-5712 (Ryan, 2026-12-14, on "The answer said that the first trip leaves at 7:37 AM, ...": "If we want to say that, then
// we should show it. But what the fuck?"): the example shows the real question and answer as asked, never a sentence
// narrating them. This fails if any card, or the copy source, goes back to narrating the answer.
describe('the real answer is shown, never narrated (CIV-5712)', () => {
  const NARRATED = /\b(the answer said|answer said that|was asked|asked “[^”]*”,)/i;
  it('the example card and the Ask card carry the exchange, with no narrated sentence', () => {
    expect(AI_ASSISTANT_COPY.cards.example.exchange).toEqual(AI_EXAMPLE_EXCHANGE);
    const ask = mcpProductCopy({ title: 'x', text: 'y' }, null).cards[0];
    expect(ask.exchange).toEqual(AI_EXAMPLE_EXCHANGE);
    for (const card of [...Object.values(AI_ASSISTANT_COPY.cards), ask]) expect(card.text).not.toMatch(NARRATED);
  });
  it('the Ask card text no longer quotes the question it shows below', () => {
    expect(AI_ASSISTANT_COPY.cards.ask.text).not.toContain(AI_EXAMPLE_EXCHANGE.question);
  });
  it('no copy source narrates it', () => {
    for (const file of ['shared/featureInventory.ts', 'shared/noticeCopy/marketingCards.ts']) {
      const src = readFileSync(join(__dirname, '../../..', file), 'utf8');
      expect(src, file).not.toMatch(/[`'"]The answer said|the answer said that \$\{/i);
    }
  });
});

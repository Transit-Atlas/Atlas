/**
 * CIV-5695 (settled under accuracy first, 2026-12-14, option 1): a route number with no agency or city is asked about,
 * never answered for a guessed agency (53 agencies run a 29). The rule rides in INSTRUCTIONS, which the first tool's
 * description also carries for apps that drop server instructions.
 */
import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS, TOOLS } from './toolDefs';

describe('a route named with no agency is asked about, never guessed (CIV-5695)', () => {
  it('says so in the server instructions and the tool list that carries them', () => {
    const rule = /route named with no agency or city[^.]*ask which agency or city is meant[^.]*never answer for a guessed agency/;
    expect(INSTRUCTIONS).toMatch(rule);
    expect(TOOLS.some(t => rule.test(t.description))).toBe(true);
  });

  it('no tool description tells the model to take the likeliest agency as a guess', () => {
    for (const t of TOOLS) expect(t.description).not.toMatch(/likeliest agency|stated guess|as a guess/i);
  });
});

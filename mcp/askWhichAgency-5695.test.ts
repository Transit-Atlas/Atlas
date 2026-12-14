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

// CIV-5764: find_route with the route alone lists the agencies that run it, so the question back can name them.
describe('find_route lists the agencies that run a route asked with no agency (CIV-5764)', () => {
  it('matches the route short name exactly, never a longer number or a lettered variant', async () => {
    const { lineRunsRoute } = await import('./atlasData');
    expect(lineRunsRoute('29 Dufferin\t29 Dufferin', '29')).toBe(true);
    expect(lineRunsRoute('29\t29', '29')).toBe(true);
    expect(lineRunsRoute('129 McCowan North\t129 McCowan North', '29')).toBe(false);
    expect(lineRunsRoute('29A\t29A Dufferin', '29')).toBe(false);
    expect(lineRunsRoute('Metro E Line\tE Metro E Line', 'e')).toBe(true);
  });

  it('takes the route alone, and the instructions send a bare route there', async () => {
    const def = TOOLS.find(t => t.name === 'find_route')!;
    expect(def.inputSchema.required).not.toContain('agency');
    expect(INSTRUCTIONS).toMatch(/call find_route with the route alone/);
    const { MCP_ANSWER_NOTES } = await import('./answerNotes');
    expect(MCP_ANSWER_NOTES.routeNumberAgencies('29', 53)).toBe('53 agencies in Atlas run a weekday route named "29" (the biggest networks first).');
    expect(MCP_ANSWER_NOTES.routeNumberAsk).toMatch(/give no figure for any of them until they say/);
  });
});

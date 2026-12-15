/**
 * Atlas-Internal#1834 (CIV-5353 round b3 FC5): asked which Canadian metros have the most people near frequent transit,
 * an answer ranked metros by people counts it worked out itself, given as Atlas's, and left out Canada's own share and
 * the rule for which metros are listed. Every coverage answer now carries a note on all three.
 */
import { describe, expect, it } from 'vitest';
import { coverageHandlers } from './coverageTools';
import { MCP_ANSWER_NOTES } from './answerNotes';

type Out = { countsNote?: string; countries?: Array<{ withinWalkOfEvery15: string; metrosCounted: number; metrosListed: number }>; comparison?: unknown[] };

describe('coverage answers say counts worked out from shares are the answer\'s own (#1834)', () => {
  it('a country answer carries the counts note beside its own shares and listed-of-counted metros', async () => {
    const out = await coverageHandlers.frequent_coverage({ country: 'Canada' }) as Out;
    expect(out.countsNote).toBe(MCP_ANSWER_NOTES.coverageCounts);
    expect(out.countries?.[0].withinWalkOfEvery15).toMatch(/%$/);
    expect(out.countries?.[0].metrosListed).toBeLessThan(out.countries![0].metrosCounted);
  });
  it('a city answer carries it too', async () => {
    const out = await coverageHandlers.frequent_coverage({ city: 'Toronto' }) as Out;
    expect(out.countsNote).toBe(MCP_ANSWER_NOTES.coverageCounts);
    expect(out.comparison?.length).toBeGreaterThan(0);
  });
  it('the note names the worked-out count as the answer\'s own, the country shares and the listing rule', () => {
    expect(MCP_ANSWER_NOTES.coverageCounts).toMatch(/is yours, so say so in the same sentence/);
    expect(MCP_ANSWER_NOTES.coverageCounts).toMatch(/Give each country's own shares/);
    expect(MCP_ANSWER_NOTES.coverageCounts).toMatch(/metrosListed of its metrosCounted metros are listed, by the rule whichMetrosNote gives/);
  });
});

/**
 * CIV-5455 (from CIV-5452): for "every route in Ontario every 5 min or better, weekday", Codex called routes_at_frequency
 * 246 times (40 agencies by 6 periods) where Opus answered with 6 rank_agencies calls. The description sends region- and
 * country-wide questions to rank_agencies.
 */
import { describe, expect, it } from 'vitest';
import { TOOLS } from './toolDefs';

const desc = (name: string) => TOOLS.find(t => t.name === name)!.description;

describe('routes_at_frequency points region-wide questions to rank_agencies (CIV-5455)', () => {
  it('names rank_agencies for a whole region or country, once per part of the day', () => {
    const d = desc('routes_at_frequency');
    expect(d).toContain('for a question about a whole region or country');
    expect(d).toContain('call rank_agencies with that region or country, once per part of the day, instead of this tool once per agency');
  });
  it('rank_agencies takes the region and country filters it is pointed to', () => {
    const rank = TOOLS.find(t => t.name === 'rank_agencies')!;
    const props = rank.inputSchema.properties as Record<string, unknown>;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['region', 'country', 'period', 'every']));
  });
});

import { describe, expect, it } from 'vitest';
import { agencyShowsValue, type ShowsPlace, type ShowsWord } from '../agencyShows';
import { mayRedistribute, redistributionExcludedSlugs, redistributionExclusion } from '../rules/redistribution';

// CIV-4067 (Ryan picked 1, Mac only): Spokane Transit's Live analysis and Live map open on the Mac for the demo and nowhere
// wider. CIV-5877 (Ryan, 2026-12-15: "The MCP is ok for scheduled data just not live"; STA's CIO, 2026-12-04: representing
// the static GTFS file "is a perfectly acceptable use of the information"): its schedules are on every MCP, the hosted one too.
const NO_WIDER_THAN_MAC: readonly ShowsWord[] = ['mac', 'nowhere'];

describe('Spokane: schedules on every MCP, Live on the Mac only (CIV-4067, CIV-5877)', () => {
  it.each(['liveAnalysis', 'liveMap'] as ShowsPlace[])('%s is never wider than "mac"', place => {
    expect(NO_WIDER_THAN_MAC).toContain(agencyShowsValue('spokane', place));
  });

  it('the hosted MCP answers Spokane\'s schedules', () => {
    expect(mayRedistribute('spokane', 'public')).toBe(true);
    expect(mayRedistribute('spokane', 'mac')).toBe(true);
    expect(redistributionExclusion('spokane', 'public')).toBeUndefined();
    expect(redistributionExcludedSlugs()).not.toContain('spokane');
  });
});

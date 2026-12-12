import { describe, expect, it } from 'vitest';
import { agencyShowsValue, type ShowsPlace, type ShowsWord } from '../agencyShows';
import { mayRedistribute, redistributionExcludedSlugs, redistributionExclusion } from '../rules/redistribution';

// CIV-4067 (Ryan picked 1, Mac only): Spokane Transit's terms need its written consent before its data is shared with other
// tools (#2301), so its MCP and Live analysis open on the Mac for the demo and nowhere wider. The hosted MCP keeps refusing it.
const NO_WIDER_THAN_MAC: readonly ShowsWord[] = ['mac', 'nowhere'];

describe('Spokane stays Mac-only in the MCP and Live analysis (CIV-4067)', () => {
  it.each(['mcp', 'liveAnalysis', 'liveMap'] as ShowsPlace[])('%s is never wider than "mac"', place => {
    expect(NO_WIDER_THAN_MAC).toContain(agencyShowsValue('spokane', place));
  });

  it('the hosted MCP refuses Spokane with its terms reason; the Mac answers for it', () => {
    expect(mayRedistribute('spokane', 'public')).toBe(false);
    expect(mayRedistribute('spokane', 'preview')).toBe(false);
    expect(redistributionExclusion('spokane', 'public')?.reason).toMatch(/until the agency gives written permission\.$/);
    expect(mayRedistribute('spokane', 'mac')).toBe(true);
    expect(redistributionExclusion('spokane', 'mac')).toBeUndefined();
    expect(redistributionExcludedSlugs()).toContain('spokane');
  });
});

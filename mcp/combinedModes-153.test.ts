import { describe, expect, it } from 'vitest';
import { modeMatches, pairsNote } from './tripTools';
import { TOOLS } from './toolDefs';

// CIV-153 (Ryan, 2026-12-12: combine routes "when needed": "if they ask how often service runs between Lawrence and Dufferin
// and Dufferin station sure but if they ask abt the 29 specifically then no"): combined_frequency names each route's mode,
// can keep to one mode (the 505 streetcar without the Line 2 subway) and says which routes it pairs.
describe('combined_frequency modes and pairs (CIV-153)', () => {
  it('matches a mode as asked against its label', () => {
    expect(modeMatches('Subway/Metro', 'subway')).toBe(true);
    expect(modeMatches('Subway/Metro', 'metro')).toBe(true);
    expect(modeMatches('Streetcar', 'streetcar')).toBe(true);
    expect(modeMatches('Streetcar', 'bus')).toBe(false);
    expect(modeMatches('Bus', '')).toBe(false);
  });

  it('names the paired routes with their modes, and says when they are different modes', () => {
    const modes = new Map([['505 — Dundas', 'Streetcar'], ['504 — King', 'Streetcar'], ['2 — Bloor-Danforth Line', 'Subway/Metro']]);
    expect(pairsNote(['505 — Dundas', '504 — King'], modes)).toBe('The combined figure pairs 505 — Dundas (Streetcar) and 504 — King (Streetcar).');
    expect(pairsNote(['505 — Dundas', '504 — King', '2 — Bloor-Danforth Line'], modes)).toMatch(/They are different modes; to combine only one, ask again with mode\.$/);
    expect(pairsNote(['505 — Dundas'], modes)).toBeNull();
  });

  it('offers mode, and its description keeps one route\'s frequency with route_frequency', () => {
    const tool = TOOLS.find(t => t.name === 'combined_frequency')!;
    expect((tool.inputSchema as { properties: Record<string, unknown> }).properties.mode).toBeTruthy();
    expect(tool.description).toContain('not when asked about one route');
  });
});

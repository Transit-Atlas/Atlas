// Ryan, 2026-12-15, of Build stats' tool cards: "what if these dynamcially reorder based on most to least use"; with the unit
// beside the number, so 261 million can't look bigger than 63.2 billion.
import { describe, expect, it } from 'vitest';
import { BUILD_STATS_TOOLS, toolsByUse } from '../buildStats';
import { compactCountShort } from '../numberText';

describe('Build stats orders its tools by use', () => {
  it('most tokens first, whatever order the list is in', () => {
    const tokens = { Claude: 63.2e9, Codex: 7.1e6, Gemini: 8.6e6, Muse: 261e6, Copilot: 1.2e6 };
    expect(toolsByUse(t => tokens[t])).toEqual(['Claude', 'Muse', 'Gemini', 'Codex', 'Copilot']);
    expect(toolsByUse(() => 0)).toEqual([...BUILD_STATS_TOOLS]);
  });
  it('writes the unit beside the number', () => {
    expect([63.2e9, 261e6, 999.7e6, 1234, 0].map(compactCountShort)).toEqual(['63.2B', '261M', '1.0B', '1,234', '0']);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6285 (CIV-6048 pick 1, Ryan: "1 and next"): a stop picked in Studio's Live opens the main map's own stop card in
// Studio's panel, with the stop's recorded figures as a section under it; never a copy of the card.
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

describe("Studio Live's stop card is the main map's (CIV-6285)", () => {
  const card = read('StudioStopCard.tsx');
  const live = read('Live.tsx');
  it('builds the main map stop card from its own data hook', () => {
    expect(card).toContain("from '../../components/Interval/panels/StopCard'");
    expect(card).toContain("from '../../components/Interval/sidebar/useStopCardData'");
    expect(card).toMatch(/<StopCard\b/);
  });
  it("puts the stop's recorded figures under it, from the figures the map's small card showed", () => {
    expect(card).toContain('extra={extra}');
    expect(live).toContain('recorded={m.stopGroups}');
  });
  it('opens in the panel, and the map shows no small card of its own for a stop', () => {
    expect(live).toMatch(/\{stopPick \? \(\s*<StudioPanel/);
    expect(live).toContain('card: stopPick ? null : m.card');
  });
});

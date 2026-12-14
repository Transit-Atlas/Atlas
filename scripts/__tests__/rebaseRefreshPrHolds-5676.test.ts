import { describe, expect, it } from 'vitest';
// @ts-expect-error: a plain .mjs CI script with no type declarations
import { applyChangedKeys } from '../../.github/scripts/rebase-refresh-pr.mjs';

// CIV-5676 (#2382): one agency can be held for the same check more than once (coast-nh day-lost three times), so
// slug+check didn't name a hold uniquely and the holds list fell back to the bot's copy whole, undoing main's edits
// (rebuilding the Vail/TARC refresh would have reverted Wolfline's hold from #2380). firstHeld now names it too.
const hold = (slug: string, check: string, firstHeld: string, extra: Record<string, unknown> = {}) =>
  ({ slug, check, firstHeld, lastHeld: firstHeld, runs: 1, outcome: 'held', ...extra });

describe('holds repeated for one slug and check merge one hold at a time (CIV-5676)', () => {
  const before = { version: 1, holds: [
    hold('coast-nh', 'day-lost', '2026-11-02', { outcome: 'cleared' }),
    hold('coast-nh', 'day-lost', '2026-12-08'),
    hold('ncsu-wolfline', 'drop', '2026-12-08'),
  ] };
  // The bot's refresh: coast-nh's open hold runs again, and Vail gets a new one.
  const after = { version: 1, holds: [
    hold('coast-nh', 'day-lost', '2026-11-02', { outcome: 'cleared' }),
    hold('coast-nh', 'day-lost', '2026-12-08', { runs: 2, lastHeld: '2026-12-14' }),
    hold('ncsu-wolfline', 'drop', '2026-12-08'),
    hold('vail', 'drop', '2026-12-14'),
  ] };
  // Main meanwhile cleared Wolfline's hold (#2380).
  const onMain = { version: 1, holds: [
    hold('coast-nh', 'day-lost', '2026-11-02', { outcome: 'cleared' }),
    hold('coast-nh', 'day-lost', '2026-12-08'),
    hold('ncsu-wolfline', 'drop', '2026-12-08', { outcome: 'cleared', outcomeOn: '2026-12-14' }),
  ] };
  const merged = applyChangedKeys(before, after, onMain).holds;

  it("keeps main's edit to a hold the bot didn't touch", () => {
    expect(merged.find((h: { slug: string }) => h.slug === 'ncsu-wolfline')).toMatchObject({ outcome: 'cleared', outcomeOn: '2026-12-14' });
  });
  it("applies the bot's edit to the right one of two holds sharing a slug and check", () => {
    const coast = merged.filter((h: { slug: string }) => h.slug === 'coast-nh');
    expect(coast.map((h: { firstHeld: string; runs: number }) => [h.firstHeld, h.runs])).toEqual([['2026-11-02', 1], ['2026-12-08', 2]]);
  });
  it("adds the bot's new hold at the end", () => {
    expect(merged.map((h: { slug: string }) => h.slug)).toEqual(['coast-nh', 'coast-nh', 'ncsu-wolfline', 'vail']);
  });
});

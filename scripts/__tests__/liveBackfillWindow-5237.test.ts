/**
 * CIV-5237: the 56-day trend backfill (run 49145358562) failed in 30 s because live-gtfs-for-window capped --days at 30
 * while the report workflow allows 56, what the recorder keeps. Both now stop at one shared value.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_ARCHIVE_KEPT_DAYS } from '../../shared/rules/live';

describe("the Live backfill's longest window is one value (CIV-5237)", () => {
  it('live-gtfs-for-window reads up to the shared value', () => {
    const src = readFileSync('scripts/live/live-gtfs-for-window.ts', 'utf8');
    expect(src).toContain('const MAX_WINDOW_DAYS = LIVE_ARCHIVE_KEPT_DAYS;');
    expect(src).not.toMatch(/MAX_WINDOW_DAYS = \d+/);
  });
  it("the report workflow's days input stops at the same number", () => {
    const yml = readFileSync('.github/workflows/live-report-refresh.yml', 'utf8');
    const top = yml.match(/\[ "\$days" -gt (\d+) \]/);
    expect(Number(top?.[1])).toBe(LIVE_ARCHIVE_KEPT_DAYS);
  });
});

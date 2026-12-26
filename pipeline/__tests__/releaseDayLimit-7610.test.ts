import { describe, expect, it } from 'vitest';
import { dayLimitReason, releaseBuiltAt } from '../releaseDayLimit';

const idAt = (iso: string) => `release-${Date.parse(iso).toString(36)}`;
/** Sunday December 27, 2026, 9:30 PM in Toronto. */
const sundayEvening = idAt('2026-12-28T02:30:00Z');

describe('one release a day, by Toronto day (CIV-7610)', () => {
  it('reads when a release was built from its id', () => {
    // The live release of December 25, built 8:19 AM Toronto by run 51787846087.
    expect(releaseBuiltAt('release-my307ee9')?.toISOString().slice(0, 10)).toBe('2026-12-25');
    expect(releaseBuiltAt('dry-run-1')).toBeNull();
  });

  it('holds a second release the same day, one that failed after its upload included', () => {
    // Nothing says whether it was published: its folder in the bucket is what counts.
    expect(dayLimitReason({ releaseIds: [sundayEvening], now: new Date('2026-12-28T04:00:00Z') })).toContain(`(2026-12-27) already sent its files: ${sundayEvening}`);
  });

  it('lets Monday 1:05 AM go after a release on Sunday evening', () => {
    const monday = new Date('2026-12-28T06:05:00Z');
    expect(dayLimitReason({ releaseIds: [sundayEvening], now: monday })).toBeNull();
    expect(dayLimitReason({ releaseIds: [sundayEvening], now: monday, weeklyRefresh: true })).toBeNull();
  });

  it("never holds the week's full refresh, even after a release past midnight", () => {
    const releaseIds = [idAt('2026-12-28T05:20:00Z')];
    const now = new Date('2026-12-28T06:05:00Z');
    expect(dayLimitReason({ releaseIds, now })).not.toBeNull();
    expect(dayLimitReason({ releaseIds, now, weeklyRefresh: true })).toBeNull();
  });

  it("lets another go for service that doesn't run, only with its Linear item", () => {
    const now = new Date('2026-12-28T04:00:00Z');
    expect(dayLimitReason({ releaseIds: [sundayEvening], now, wrongService: 'CIV-7604' })).toBeNull();
    expect(dayLimitReason({ releaseIds: [], now, wrongService: 'yes' })).toContain("isn't a Linear item");
  });
});

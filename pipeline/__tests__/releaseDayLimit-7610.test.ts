import { describe, expect, it } from 'vitest';
import { dayLimitReason, releaseBuiltAt, unfinishedReason, unfinishedRelease } from '../releaseDayLimit';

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

describe('a new full run waits for a broken upload that can be finished (CIV-7610)', () => {
  const live = idAt('2026-12-26T06:00:00Z'), broken = idAt('2026-12-27T06:00:00Z');
  const saved = [{ runId: '77', savedAt: new Date('2026-12-27T07:00:00Z') }];
  const ask = (o: { liveId?: string; complete?: string[]; saved?: typeof saved; now?: string; ids?: string[] } = {}) => unfinishedRelease({
    releaseIds: o.ids ?? [live, broken], liveId: o.liveId ?? live, now: new Date(o.now ?? '2026-12-28T12:00:00Z'),
    complete: async id => (o.complete ?? []).includes(id), saved: async () => o.saved ?? saved,
  });

  it('the day after, naming the release and the run that finish it', async () => {
    const found = await ask();
    expect(found).toEqual({ releaseId: broken, runId: '77' });
    expect(unfinishedReason(found!)).toContain(`release_id=${broken}, upload_run_id=77`);
    // CIV-7794: one its checks refuse for good has a way out.
    expect(unfinishedReason(found!)).toContain('If its checks refuse the release after that, it stops holding new runs');
  });

  it('not once it is finished, live, older than the live one, past its 3 days, or without its saved files', async () => {
    expect(await ask({ complete: [broken] })).toBeNull();
    expect(await ask({ liveId: broken })).toBeNull();
    expect(await ask({ liveId: idAt('2026-12-28T06:00:00Z') })).toBeNull();
    expect(await ask({ now: '2026-12-30T07:00:00Z' })).toBeNull();
    expect(await ask({ saved: [] })).toBeNull();
  });

  it("doesn't take a later release's saved files for its own", async () => {
    const later = idAt('2026-12-28T06:00:00Z');
    expect(await ask({ ids: [live, broken, later], complete: [later], saved: [{ runId: '88', savedAt: new Date('2026-12-28T07:00:00Z') }] })).toBeNull();
  });

  it('stops, rather than guess, when the live release cannot be read', async () => {
    await expect(ask({ liveId: '' })).rejects.toThrow('Could not tell');
  });
});

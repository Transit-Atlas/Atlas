/**
 * CIV-5460 (Strategy's CIV-5454 review): the daily feed check raises an agency the release gate holds when its kept
 * timetable ends within 14 days (MBTA ended 12-12 behind a 12-07 refusal, unraised), and raises holds again once they're
 * over 14 days old (28 open holds, some since 11-02).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { HELD_ALERT_DAYS, heldAgencyAlerts, heldAlertsMarkdown } from '../heldAgencyAlerts';
import { markFeedHeld, type FeedMetaFields } from '../refreshMeta';

const TODAY = '20261213';

describe('held agency alerts (CIV-5460)', () => {
  it('lists a held agency ending within 14 days or already ended, and one held over 14 days; not a fresh hold far from ending', () => {
    const alerts = heldAgencyAlerts([
      { slug: 'mbta', refusedFeedSha256: 'x', refusedSince: '20261207', lastFeedExpiry: '20261212' },
      { slug: 'soon', refusedFeedSha256: 'x', refusedSince: '20261210', lastFeedExpiry: '20261227' },
      { slug: 'old', refusedFeedSha256: 'x', refusedSince: '20261102', lastFeedExpiry: '20270630' },
      { slug: 'fresh', refusedFeedSha256: 'x', refusedSince: '20261210', lastFeedExpiry: '20270630' },
      { slug: 'free', refusedFeedSha256: null, lastFeedExpiry: '20261212' },
    ], TODAY);
    expect(alerts.map(a => [a.slug, a.status, a.endingSoon, a.longHeld])).toEqual([
      ['mbta', 'held, expired', true, false],
      ['soon', 'held', true, false],
      ['old', 'held', false, true],
    ]);
    expect(HELD_ALERT_DAYS).toBe(14);
  });
  it('counts a hold from before its start was recorded as long held, so it is raised until cleared', () => {
    expect(heldAgencyAlerts([{ slug: 'legacy', refusedFeedSha256: 'x', lastFeedExpiry: '20270630' }], TODAY).map(a => a.longHeld)).toEqual([true]);
  });
  it('records the hold start once, on the first refusal', () => {
    const a = { refusedFeedSha256: 'x', lastFeedExpiry: '20270630' } as FeedMetaFields;
    markFeedHeld(a, '20261207');
    markFeedHeld(a, '20261213');
    expect(a.refusedSince).toBe('20261207');
  });
  it('writes one table, with the reason each agency is listed', () => {
    const md = heldAlertsMarkdown(heldAgencyAlerts([{ slug: 'mbta', refusedFeedSha256: 'x', refusedSince: '20261207', lastFeedExpiry: '20261212' }], TODAY), TODAY);
    expect(md).toContain('| mbta | held, expired | 2026-12-12 | 2026-12-07 | kept timetable has ended |');
    expect(heldAlertsMarkdown([], TODAY)).toMatch(/^No held agency/);
  });
  it('the daily feed check runs it and files the issue, without blocking the refresh', () => {
    const wf = load(readFileSync(join(process.cwd(), '.github/workflows/daily-feed-check.yml'), 'utf8')) as { jobs: { check: { steps: { name?: string; run?: string; 'continue-on-error'?: boolean; env?: Record<string, string> }[] } } };
    const steps = wf.jobs.check.steps;
    const list = steps.find(s => s.run?.includes('check-held-agencies.ts'))!;
    const file = steps.find(s => s.name === 'File or update the held agencies issue')!;
    expect(list['continue-on-error']).toBe(true);
    expect(file['continue-on-error']).toBe(true);
    expect(file.env?.GH_REPO).toBe('Transit-Atlas/Atlas-Internal');
    expect(steps.indexOf(list)).toBeLessThan(steps.findIndex(s => s.name === 'Refresh only the newer agencies'));
  });
});

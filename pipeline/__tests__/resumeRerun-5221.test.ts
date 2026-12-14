/**
 * CIV-5221: Ryan picked 1 for NC State Wolfline ("1 and next?"): show the break schedule now and go back to the term
 * schedule on its own on Jan 11. A refresh records the earliest date a paused line runs again (from the feed's calendar),
 * and the daily feed check refreshes the agency on that date.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agenciesToRerunForResume, earliestResumeDate, RESUME_RERUN_DAYS } from '../resumeRerun';
import { laterServiceByRoute } from '../seasonalPause';
import { stampFeedMeta, type FeedMetaFields } from '../refreshMeta';
import { withPending } from '../../scripts/audit/check-resuming-agencies';

const cal = (service_id: string, start_date: string, end_date: string) => ({ service_id, monday: '1', tuesday: '1', wednesday: '1', thursday: '1', friday: '1', saturday: '0', sunday: '0', start_date, end_date });

describe('the resume date comes from the feed calendar (CIV-5221)', () => {
  it("NCSU-shaped feed: term-only routes paused over the break resume on the term's first day", () => {
    const resuming = laterServiceByRoute({
      calendar: [cal('break', '20261214', '20270108'), cal('term', '20270111', '20270430')],
      calendarDates: [],
      trips: [{ route_id: '20', service_id: 'break' }, { route_id: '20', service_id: 'term' }, { route_id: '40', service_id: 'term' }, { route_id: '51', service_id: 'term' }],
      weekDates: ['20261214', '20261215', '20261216', '20261217', '20261218'],
    });
    expect(resuming).toEqual({ 40: '20270111', 51: '20270111' });
    expect(earliestResumeDate(resuming)).toBe('20270111');
    expect(earliestResumeDate({})).toBeNull();
  });

  it('a refresh records the date, and clears it once no line is paused', () => {
    const agency: FeedMetaFields = {};
    const base = { feedExpiry: '20271231', feedVersion: null, peekedExpiry: '20271231', peekedVersion: null, todayYmd: '2026-12-14' };
    stampFeedMeta(agency, { ...base, resumeDate: '20270111' });
    expect(agency.nextResumeDate).toBe('20270111');
    stampFeedMeta(agency, { ...base });
    expect(agency.nextResumeDate).toBe('20270111');
    stampFeedMeta(agency, { ...base, todayYmd: '2027-01-11', resumeDate: null });
    expect(agency.nextResumeDate).toBeUndefined();
  });
});

describe('the daily check refreshes an agency on its resume date (CIV-5221)', () => {
  const ncsu = { slug: 'ncsu-wolfline', nextResumeDate: '20270111', lastRefreshedAt: '2027-01-04' };
  it('not before the date, on it, and for a week after while no refresh has run since', () => {
    expect(agenciesToRerunForResume([ncsu], '20270110')).toEqual([]);
    expect(agenciesToRerunForResume([ncsu], '20270111')).toEqual([{ slug: 'ncsu-wolfline', resumeDate: '20270111' }]);
    expect(agenciesToRerunForResume([ncsu], '20270118')).toHaveLength(1);
    expect(RESUME_RERUN_DAYS).toBe(7);
    expect(agenciesToRerunForResume([ncsu], '20270119')).toEqual([]);
  });
  it('not again once a refresh ran on or after the date (the Monday run on Jan 11 itself)', () => {
    expect(agenciesToRerunForResume([{ ...ncsu, lastRefreshedAt: '2027-01-11' }], '20270111')).toEqual([]);
  });
  it("the open refresh pull request's newer dates win over main's", () => {
    const merged = withPending([{ slug: 'ncsu-wolfline', lastRefreshedAt: '2026-12-08' }, { slug: 'ttc' }], [ncsu]);
    expect(merged).toEqual([ncsu, { slug: 'ttc' }]);
  });
  it('the daily feed check runs the list and refreshes those agencies in write mode', () => {
    const yml = readFileSync('.github/workflows/daily-feed-check.yml', 'utf8');
    expect(yml).toMatch(/npx tsx scripts\/audit\/check-resuming-agencies\.ts --pending-index/);
    expect(yml).toMatch(/RESUME: \$\{\{ steps\.resume\.outputs\.slugs \}\}/);
    expect(yml).toMatch(/SLUGS=\$\(printf '%s\\n' \$PEEK \$RESUME \| sort -u \| xargs\)/);
    expect(yml).toMatch(/gh workflow run refresh-feeds\.yml -f agencies="\$SLUGS" -f mode=write/);
  });
});

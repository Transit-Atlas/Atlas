/**
 * CIV-4830 (settled under accuracy first, 2026-12-12; Ryan 2026-12-09: "Like history it makes sense but ormal map not"): an
 * agency over ENDED_SCHEDULE_HIDE_DAYS days ended leaves the map, its search, the lists and the agency pages, and stays in
 * History, on CIV-4443's cut-off (no new number); the pipeline's own sets don't change.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { withoutLongEnded, type SupplementalFeedMeta } from '../feedAvailability';
import { addDaysYmd } from '../ymdDates';
import { ENDED_SCHEDULE_HIDE_DAYS } from '../rules/limits';

const at = (ymd: string) => new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}T23:00:00Z`);
const end = '20260901';
const agencies: Array<{ slug: string; lastFeedExpiry: string | null; timezone: string; lastSupplementalFeeds?: SupplementalFeedMeta[] }> = [
  { slug: 'ended', lastFeedExpiry: end, timezone: 'UTC' },
  { slug: 'current', lastFeedExpiry: '20991231', timezone: 'UTC' },
  { slug: 'undated', lastFeedExpiry: null, timezone: 'UTC' },
  { slug: 'rail-ended', lastFeedExpiry: '20991231', lastSupplementalFeeds: [{ feedExpiry: end, feedVersion: null, rawArchiveKey: null }], timezone: 'UTC' },
];

describe('long-ended agencies leave the map, lists and pages (CIV-4830)', () => {
  it('keeps an agency through day 90 after its end and drops it from day 91, on the earliest feed end', () => {
    expect(withoutLongEnded(agencies, at(addDaysYmd(end, ENDED_SCHEDULE_HIDE_DAYS))).map(a => a.slug)).toEqual(['ended', 'current', 'undated', 'rail-ended']);
    expect(withoutLongEnded(agencies, at(addDaysYmd(end, ENDED_SCHEDULE_HIDE_DAYS + 1))).map(a => a.slug)).toEqual(['current', 'undated']);
  });
  it('the map, search and lists read the filtered set, which keeps any agency History has', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/withoutLongEnded\(visibleAgencies\)/);
    expect(app).toMatch(/listed\.has\(a\.slug\) \|\| historyAgencySlugs\?\.has\(a\.slug\)/);
    expect(app).toMatch(/const intervalAgencies = listedAgencies;/);
    expect(app).toMatch(/<InfoPanel [^>]*agencies=\{listedAgencies\}/);
  });
  it('agency pages (and so the sitemap and area pages) use the same cut-off', () => {
    // CIV-5843: the rule moved to agencyPageListed in agencyIndex.ts (the one list the coverage counts read);
    // agencyPagesData applies it, and it still carries the CIV-4443 cut-off on validThrough.
    const pages = readFileSync('shared/agencyPagesData.ts', 'utf8');
    expect(pages).toMatch(/agencyPageListed\(a, agencyPagesWhere\(BETA_BUILD\)\)/);
    expect(readFileSync('shared/agencyIndex.ts', 'utf8')).toMatch(/!endedScheduleHidden\(a\.validThrough, agencyTodayYmd\(a\)\)/);
  });
  it('the shared shows setting and the pipeline sets stay untouched', () => {
    for (const f of ['shared/agencyShows.ts', 'shared/agencyCatalog.ts', 'shared/agencyVisibility.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/withoutLongEnded|scheduleEndedLong|endedScheduleHidden/);
    }
  });
});

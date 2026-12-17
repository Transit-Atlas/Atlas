import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { peekFeedDates, readFeedTables } from '../feedDates';
import { isPlaceholderFeedEnd, recordedFeedExpiry } from '../refreshMeta';
import { findListingEnd, type ServiceDayTableInput } from '../serviceDays';
import { agencyDatesText, scheduleCoversUntilText } from '../../shared/agencyPages/dates';

/** Athens, Ohio (CIV-6256): every route ends on `most` but Line 5 Plains, which has no short name and runs to the end of 2027. */
async function athens(most: string, trips = 1): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('feed_info.txt', 'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version\nPassio,https://example.test,en,20261215,20270115,20260917\n');
  zip.file('routes.txt', 'route_id,agency_id,route_short_name,route_long_name,route_type\n1,a,2,APT Line 2,3\n5,a,,Line 5 Plains,3\n');
  zip.file('calendar.txt', `service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nmost,1,1,1,1,1,1,1,20240101,${most}\nplains,1,1,1,1,1,0,0,20250101,20271231\n`);
  zip.file('trips.txt', `route_id,service_id,trip_id\n${Array.from({ length: trips }, (_, i) => `1,most,t1${i}\n`).join('')}5,plains,t2\n`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function read(most: string, todayYmd: string, withoutRoutes?: string[]) {
  const d = await peekFeedDates(await athens(most), undefined, { withoutRoutes, todayYmd });
  return {
    end: recordedFeedExpiry(d.feedInfoEnd, d.feedExpiry, todayYmd, d.calendarOnlyEnd),
    noEnd: isPlaceholderFeedEnd(d.feedInfoEnd, d.feedExpiry, todayYmd, d.calendarOnlyEnd, d.blanketYearEnd),
  };
}

describe("an agency's end date read without one route (CIV-6256)", () => {
  it('reads the date the other routes end, and so no "no fixed end date"', async () => {
    expect(await read('20261231', '20261216')).toEqual({ end: '20271231', noEnd: true });
    const athensNow = await read('20261231', '20261216', ['Line 5 Plains']);
    expect(athensNow).toEqual({ end: '20261231', noEnd: false });
    expect(scheduleCoversUntilText({ lastFeedExpiry: athensNow.end }, '20261216')).toBe('2026-12-31');
  });

  it('changes nothing once a file with later dates is posted', async () => {
    expect(await read('20271231', '20261220', ['Line 5 Plains'])).toEqual(await read('20271231', '20261220'));
  });

  it('keeps the end day itself, then reads the whole file again: Line 5 Plains still runs', async () => {
    expect((await read('20261231', '20261231', ['Line 5 Plains'])).end).toBe('20261231');
    expect(await read('20261231', '20270101', ['Line 5 Plains'])).toEqual({ end: '20271231', noEnd: true });
  });

  it("says most routes end or have ended, whatever the day of the next refresh: the page's own words", async () => {
    const page = async (day: string) => {
      const buf = await athens('20261231', 10), tables = await readFeedTables(buf);
      const listing = findListingEnd({ ...(tables as unknown as Pick<ServiceDayTableInput, 'calendar' | 'calendarDates' | 'trips'>), routes: tables.routes as never, anchor: day, fileDate: '20261214' });
      const { end, noEnd } = await read('20261231', day, ['Line 5 Plains']);
      return agencyDatesText({ lastRefreshedAt: '2026-12-15', validThrough: end, noFeedEnd: noEnd, noFeedEndRolling: noEnd, listingEndedOn: listing?.date, timezone: 'America/New_York' }, null, day);
    };
    expect(await page('20261230')).toBe('Based on the agency’s published schedule. This schedule was added on Dec 15, 2026 and covers service until Dec 31, 2026.');
    expect(await page('20270102')).toContain('This agency’s scheduled service for most routes ended Dec 31, 2026, and they haven’t released updated data.');
  });
});

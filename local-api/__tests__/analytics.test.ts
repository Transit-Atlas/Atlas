import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { dailyOf, engagedRequests, withNewAndReturning, moreRequests, readToday, readWindow, TODAY_REQUESTS, windowRequests } from '../analytics';
import { actionName, analyticsFailureReason, ENGAGED_EVENTS, ANALYTICS_COPY, ANALYTICS_LABEL_MAX, ANALYTICS_TOP_ROWS, placeName, renamedRows, shortLabel, sourceName } from '../../shared/analyticsReport';

// CIV-5980: never the real kept figures in tests.
process.env.GA4_CACHE_FILE = join(mkdtempSync(join(tmpdir(), 'ga4-cache-')), 'none.json');

// CIV-2068: the Analytics page's figures from the GA4 Data API (read-only key on this Mac).
describe('Analytics through the local API', () => {
  it('asks for totals (and the window before), top pages, countries, sources and visitors per day, up to yesterday', () => {
    const reqs = windowRequests(7);
    expect(reqs).toHaveLength(5); // batchRunReports' limit
    const [totals, pages, countries, sources, daily] = reqs;
    expect(totals.dateRanges).toEqual([{ startDate: '7daysAgo', endDate: 'yesterday' }, { startDate: '14daysAgo', endDate: '8daysAgo' }]);
    expect(totals.metrics.map(m => m.name)).toEqual(['sessions', 'activeUsers', 'screenPageViews', 'averageSessionDuration']);
    expect(pages.dimensions?.[0].name).toBe('pagePath');
    expect(countries.dimensions?.[0].name).toBe('country');
    expect(sources.dimensions?.[0].name).toBe('sessionSource');
    expect(daily.dimensions?.[0].name).toBe('date');
    expect(daily.dateRanges).toEqual([{ startDate: '7daysAgo', endDate: 'yesterday' }]);
    expect(pages.limit).toBe(ANALYTICS_TOP_ROWS);
    expect(windowRequests(28)[0].dateRanges[1]).toEqual({ startDate: '56daysAgo', endDate: '29daysAgo' });
  });

  it('reads the answer in that order, matching each total to its date range whatever order GA sends them', () => {
    const w = readWindow(28, [
      { rows: [
        { dimensionValues: [{ value: 'date_range_1' }], metricValues: [{ value: '60' }, { value: '45' }, { value: '300' }, { value: '100.5' }] },
        { dimensionValues: [{ value: 'date_range_0' }], metricValues: [{ value: '120' }, { value: '90' }, { value: '400' }, { value: '250.25' }] },
      ] },
      { rows: [{ dimensionValues: [{ value: '/' }], metricValues: [{ value: '250' }] }] },
      { rows: [{ dimensionValues: [{ value: 'Canada' }], metricValues: [{ value: '70' }] }] },
      { rows: [{ dimensionValues: [{ value: 'google' }], metricValues: [{ value: '30' }] }] },
      { rows: [{ dimensionValues: [{ value: '20261121' }], metricValues: [{ value: '5' }] }] },
    ]);
    expect(w).toEqual({
      days: 28,
      totals: { visits: 120, visitors: 90, pageViews: 400, visitSeconds: 250.25 },
      previous: { visits: 60, visitors: 45, pageViews: 300, visitSeconds: 100.5 },
      pages: [{ name: '/', value: 250 }],
      countries: [{ name: 'Canada', value: 70 }],
      sources: [{ name: 'google', value: 30 }],
      daily: [{ date: '20261121', visitors: 5 }],
      regions: [],
      returning: 0,
      actions: [],
      cities: [],
      filters: [],
      engaged: { now: 0, previous: 0 },
    });
    const row = (name: string, v: string) => ({ dimensionValues: [{ value: name }], metricValues: [{ value: v }] });
    const more = readWindow(14, [], [
      { rows: [row('Ontario', '40')] },
      { rows: [row('new', '30'), row('returning', '12')] },
      { rows: [row('filter_changed', '696')] },
      { rows: [row('Toronto', '35')] },
      { rows: [
        { dimensionValues: [{ value: 'period' }, { value: 'midday' }], metricValues: [{ value: '62' }] },
        { dimensionValues: [{ value: '(not set)' }, { value: '(not set)' }], metricValues: [{ value: '3' }] },
      ] },
    ]);
    // CIV-5784: filter_changed by filter and value; GA's "(not set)" (events from before the dimensions existed) left out.
    expect(more.filters).toEqual([{ filter: 'period', value: 'midday', count: 62 }]);
    expect(more.regions).toEqual([{ name: 'Ontario', value: 40 }]);
    expect(more.returning).toBe(12);
    expect(more.actions).toEqual([{ name: 'filter_changed', value: 696 }]);
    expect(more.cities).toEqual([{ name: 'Toronto', value: 35 }]);
    expect(readWindow(14, []).totals).toEqual({ visits: 0, visitors: 0, pageViews: 0, visitSeconds: 0 });
    expect(readWindow(14, []).previous).toEqual({ visits: 0, visitors: 0, pageViews: 0, visitSeconds: 0 });
  });

  it('asks the second batch for US and Canada regions, new against returning, Atlas’s own events and cities', () => {
    const [regions, returning, actions, cities, filters] = moreRequests(14);
    expect(moreRequests(14)).toHaveLength(5);
    expect(regions.dimensions[0].name).toBe('region');
    expect(regions.dimensionFilter?.filter?.inListFilter?.values).toEqual(['United States', 'Canada']);
    expect(regions.dateRanges).toEqual([{ startDate: '14daysAgo', endDate: 'yesterday' }]);
    expect(returning.dimensions[0].name).toBe('newVsReturning');
    expect(actions.dimensions[0].name).toBe('eventName');
    expect(actions.dimensionFilter?.notExpression?.filter.inListFilter?.values).toContain('page_view');
    expect(cities.dimensions[0].name).toBe('city');
    // CIV-5784: the filter breakdown reads the event's two registered custom dimensions, filter_changed only.
    expect(filters.dimensions.map(d => d.name)).toEqual(['customEvent:filter_name', 'customEvent:filter_value']);
    expect(filters.dimensionFilter?.filter?.stringFilter?.value).toBe('filter_changed');
  });

  it('asks a third batch for engaged visits in the window and the one before, and reads both (CIV-5781)', () => {
    const [req] = engagedRequests(28);
    expect(req.dateRanges).toEqual([{ startDate: '28daysAgo', endDate: 'yesterday' }, { startDate: '56daysAgo', endDate: '29daysAgo' }]);
    expect(req.metrics).toEqual([{ name: 'sessions' }]);
    expect(req.dimensionFilter.filter.inListFilter.values).toEqual([...ENGAGED_EVENTS]);
    const range = (r: string, v: string) => ({ dimensionValues: [{ value: r }], metricValues: [{ value: v }] });
    expect(readWindow(28, [], [], [{ rows: [range('date_range_1', '35'), range('date_range_0', '97')] }]).engaged).toEqual({ now: 97, previous: 35 });
  });

  it('fills a day GA leaves out (no visits) with 0, across a month end', () => {
    const row = (date: string, v: string) => ({ dimensionValues: [{ value: date }], metricValues: [{ value: v }] });
    expect(dailyOf({ rows: [row('20261101', '3'), row('20261029', '4'), row('20261031', '2')] })).toEqual([
      { date: '20261029', visitors: 4 }, { date: '20261030', visitors: 0 }, { date: '20261031', visitors: 2 }, { date: '20261101', visitors: 3 },
    ]);
    expect(dailyOf(undefined)).toEqual([]);
  });

  // CIV-5783: the Visitors chart test needs each day's new and returning visitors; GA's "(not set)" is in neither.
  it('adds each day\'s new and returning visitors from one date-by-newVsReturning report', () => {
    expect(engagedRequests(28)[1]).toMatchObject({ dimensions: [{ name: 'date' }, { name: 'newVsReturning' }], metrics: [{ name: 'activeUsers' }] });
    const r = (date: string, kind: string, v: string) => ({ dimensionValues: [{ value: date }, { value: kind }], metricValues: [{ value: v }] });
    const daily = [{ date: '20261208', visitors: 103 }, { date: '20261209', visitors: 40 }];
    expect(withNewAndReturning(daily, { rows: [r('20261208', 'new', '80'), r('20261208', 'returning', '21'), r('20261208', '(not set)', '2'), r('20261209', 'returning', '40')] })).toEqual([
      { date: '20261208', visitors: 103, newVisitors: 80, returning: 21 },
      { date: '20261209', visitors: 40, newVisitors: 0, returning: 40 },
    ]);
    expect(withNewAndReturning(daily, undefined)).toBe(daily);
  });

  it('answers not available without the key on this Mac', async () => {
    process.env.GA4_KEY_FILE = '/nonexistent/key.json';
    const { default: handler } = await import('../analytics');
    expect(await (await handler.fetch(new Request('http://localhost:5001/api/analytics'))).json()).toEqual({ available: false });
  });

  it('says why Google failed, in a few words, and logs the error (CIV-4931)', () => {
    const timeout = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    expect(analyticsFailureReason(timeout)).toBe('Google Analytics timed out');
    expect(analyticsFailureReason(new Error('token 401'))).toBe('Google sign-in failed (401)');
    expect(analyticsFailureReason(new Error('report 429'))).toBe('Google Analytics answered with an error (429)');
    expect(analyticsFailureReason(new TypeError('fetch failed'))).toBe('Google Analytics couldn’t be reached');
    expect(ANALYTICS_COPY.unavailableBecause('Google Analytics timed out')).toBe('Analytics can’t be read: Google Analytics timed out.');
  });

  it('a failed read answers not available with its reason, and logs the error without the key (CIV-4931)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ga4-'));
    writeFileSync(join(dir, 'key.json'), JSON.stringify({ client_email: 'x@example.com', private_key: 'not-a-real-key' }));
    process.env.GA4_KEY_FILE = join(dir, 'key.json');
    process.env.GA4_PROPERTY_ID = '123';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { default: handler } = await import('../analytics');
      expect(await (await handler.fetch(new Request('http://localhost:5001/api/analytics'))).json()).toEqual({ available: false, reason: 'Google Analytics couldn’t be reached' });
      expect(log).toHaveBeenCalledTimes(1);
      expect(String(log.mock.calls[0][0])).toMatch(/^\[analytics\] Google Analytics read failed: /);
      expect(String(log.mock.calls[0][0])).not.toContain('not-a-real-key');
    } finally {
      log.mockRestore();
      delete process.env.GA4_PROPERTY_ID;
      process.env.GA4_KEY_FILE = '/nonexistent/key.json';
    }
  });

  it('names sources in words and adds up a site’s several addresses', () => {
    expect(['(direct)', 'google', 'bing', 'ig', 'm.facebook.com', 'teams.public.onecdn.static.microsoft', 'chatgpt.com', 'open.toronto.ca', 'example.org'].map(sourceName))
      .toEqual(['Direct', 'Google', 'Bing', 'Instagram', 'Facebook', 'Microsoft Teams', 'ChatGPT', 'City of Toronto open data', 'example.org']);
    expect(placeName('(not set)')).toBe('Not known');
    expect(renamedRows([{ name: 'google', value: 5 }, { name: 'm.facebook.com', value: 4 }, { name: 'facebook.com', value: 3 }], sourceName))
      .toEqual([{ name: 'Facebook', value: 7 }, { name: 'Google', value: 5 }]);
    expect(shortLabel('x'.repeat(40))).toHaveLength(ANALYTICS_LABEL_MAX);
    expect(shortLabel('/agency/metrostlouis')).toBe('/agency/metrostlouis');
    expect(actionName('filter_changed')).toBe('Filter changed');
  });
});

// CIV-6372 (Ryan, on the grid's empty eighth slot: "There's room for it so idk"): today so far, read apart from the windows,
// which stay on finished days.
describe('today so far (CIV-6372)', () => {
  it('asks for today only, with no filter the windows lack, and leaves the windows ending yesterday', () => {
    expect(TODAY_REQUESTS).toEqual([{ dateRanges: [{ startDate: 'today', endDate: 'today' }], metrics: [{ name: 'activeUsers' }] }]);
    expect(TODAY_REQUESTS[0]).not.toHaveProperty('dimensionFilter');
    expect(windowRequests(28)[0].metrics.map(m => m.name)).toContain(TODAY_REQUESTS[0].metrics[0].name);
    for (const r of windowRequests(28)) expect(r.dateRanges[0].endDate).toBe('yesterday');
  });
  it('reads the visitors, and 0 when Google has no row yet', () => {
    expect(readToday([{ rows: [{ metricValues: [{ value: '42' }] }] }])).toEqual({ visitors: 42 });
    expect(readToday([{}])).toEqual({ visitors: 0 });
  });
});

// CIV-6011: beta shares the GA property, so every report reads the public site's host only, its own filter kept.
describe('GA reports count the public site only (CIV-6011)', () => {
  it('adds the host filter alone, or beside a report\'s own filter', async () => {
    const { publicSiteOnly, moreRequests } = await import('../analytics');
    const host = { filter: { fieldName: 'hostName', stringFilter: { value: 'www.transitatlas.fyi' } } };
    expect((publicSiteOnly({ metrics: [] }) as { dimensionFilter: unknown }).dimensionFilter).toEqual(host);
    const own = moreRequests(28)[0].dimensionFilter;
    expect((publicSiteOnly(moreRequests(28)[0]) as { dimensionFilter: unknown }).dimensionFilter).toEqual({ andGroup: { expressions: [host, own] } });
  });
});

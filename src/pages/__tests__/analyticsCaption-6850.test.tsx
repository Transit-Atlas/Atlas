// @vitest-environment jsdom
// CIV-6850 (Ryan: the caption's "up to yesterday" "is now wrong too"): the line under Analytics' title says the days, last day
// and today figure the page itself shows. CIV-6851 (Ryan: "should be at the bottom too of the page not the top imo"): the page
// views note is the last thing on the page.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_COPY as C, analyticsIntro, PAGE_VIEWS_FIXED_ON, type AnalyticsWindow } from '../../../shared/analyticsReport';
import { shortDate } from '../../../shared/dateText';
import AnalyticsPage from '../AnalyticsPage';

const totals = { visits: 10, visitors: 9, pageViews: 20, visitSeconds: 60 };
const windowOf = (daily: string[]): AnalyticsWindow => ({
  days: 28, totals, previous: totals, pages: [{ name: '/docs', value: 3 }], countries: [{ name: 'Canada', value: 9 }], sources: [{ name: 'google', value: 5 }],
  daily: daily.map(date => ({ date, visitors: 1 })), regions: [], returning: 2, actions: [], cities: [], filters: [], engaged: { now: 1, previous: 1 },
});
const show = (body: unknown) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })));
  return render(<MemoryRouter><AnalyticsPage /></MemoryRouter>);
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Analytics caption (CIV-6850)', () => {
  it('names the last day drawn and says today is there only where its tile is', () => {
    const w = windowOf(['20261220', '20261221']);
    expect(analyticsIntro(w, { visitors: 4 })).toBe('Visits to the public site from Google Analytics over the last 28 days, up to Dec 21, 2026, plus today so far.');
    expect(analyticsIntro(w)).toBe('Visits to the public site from Google Analytics over the last 28 days, up to Dec 21, 2026.');
  });

  it('the page shows it from the figures it drew, kept ones included, never a typed day', async () => {
    const w = windowOf(['20261209', '20261210']);
    const { container } = show({ available: true, windows: [w], today: { visitors: 4 }, asOf: '2026-12-11T12:00:00Z', staleBecause: 'Google Analytics timed out' });
    await waitFor(() => expect(screen.getByText(analyticsIntro(w, { visitors: 4 }))).toBeTruthy());
    expect(container.textContent).toContain('up to Dec 10, 2026');
    expect(container.textContent).not.toMatch(/yesterday/i);
    expect(screen.getByText(C.today)).toBeTruthy();
  });

  it('the page views note comes after every section (CIV-6851)', async () => {
    const { container } = show({ available: true, windows: [windowOf(['20261220', '20261221'])], asOf: '2026-12-22T12:00:00Z' });
    const note = await screen.findByText(C.pageViewsNote(shortDate(PAGE_VIEWS_FIXED_ON)!));
    const sections = [...container.querySelectorAll('section')];
    expect(sections.length).toBeGreaterThan(2);
    for (const s of sections) expect(s.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

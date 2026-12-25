// @vitest-environment jsdom
// CIV-7303 (Ryan: "the choices could be right aligned under the bar nstead of left aligned like they are here"): each
// filter's choices, "N more choices" and the list it opens sit in the bar's column and end at its right edge.
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_COPY as C, type AnalyticsWindow } from '../../../shared/analyticsReport';
import { ANALYTICS_FILTER_TOP_CHOICES } from '../../../shared/analyticsFilters';
import AnalyticsPage from '../AnalyticsPage';

const totals = { visits: 10, visitors: 9, pageViews: 20, visitSeconds: 60 };
const values = ['midday', 'pmPeak', 'amPeak', 'evening', 'overnight'];
const window28: AnalyticsWindow = {
  days: 28, totals, previous: totals, pages: [{ name: '/docs', value: 3 }], countries: [{ name: 'Canada', value: 9 }], sources: [{ name: 'google', value: 5 }],
  daily: [{ date: '20261220', visitors: 1 }], regions: [], returning: 2, actions: [{ name: 'filter_change', value: 20 }], cities: [], engaged: { now: 1, previous: 1 },
  filters: values.map((value, i) => ({ filter: 'period', value, count: 20 - i })),
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Filters Visitors Changed (CIV-7303)', () => {
  it('puts the choices and the rest under the bar, ending at its right edge', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ available: true, windows: [window28], asOf: '2026-12-22T12:00:00Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
    render(<MemoryRouter><AnalyticsPage /></MemoryRouter>);
    const more = await screen.findByText(C.moreChoices(values.length - ANALYTICS_FILTER_TOP_CHOICES));
    expect(more.className).toContain('ml-auto');
    const under = more.closest('details')!.parentElement!;
    // The bar's column from sm up; on a phone it starts under the name and still ends with the bar.
    for (const c of ['text-right', 'col-span-2', 'sm:col-span-1', 'sm:col-start-2']) expect(under.className).toContain(c);
    const bar = under.parentElement!.parentElement!.querySelector('button')!;
    expect(under.parentElement!.style.gridTemplateColumns).toBe(bar.style.gridTemplateColumns);
    const lists = [...under.querySelectorAll('span.flex')];
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list.className).toContain('justify-end');
  });
});

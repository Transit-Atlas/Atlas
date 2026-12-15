import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../shared/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../../shared/config')>();
  return { ...actual, FEATURES: { ...actual.FEATURES, live: true, liveReports: true } };
});

import LiveAgencyPage from '../apps/live/LiveAgencyPage';
// The late-stops map (CIV-1405) needs a browser with WebGL; its dots are tested in lateStopsMapModel.test.ts.
vi.mock('../apps/live/components/LateStopsMapLazy', () => ({ default: () => null }));

const stretch = { route: '510', routeLabel: '510 Spadina', directionId: 1, direction: 'Northbound', fromStopId: 'a', toStopId: 'b', fromName: 'Queens Quay West', toName: 'King St West', n: 500 };
const summary = {
  schema: 1, agency: 'ttc', generatedAt: '2026-10-17T20:00:00Z', totalRoutes: 1, covered: ['510'], held: [], weekly: null, daily: { late: [], delivered: [], tripTime: [], extraWait: [], bunching: [] },
  routes: [], worstStops: [], delayStarts: [{ ...stretch, value: 2.4 }], bunchingForms: [{ ...stretch, value: 0.31, fromShare: 0.1, toShare: 0.41 }, { ...stretch, toStopId: 'c', toName: 'Queen St West', value: 0.33 }],
};

describe('Live agency page', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ status: 'ready', summary }) })));
  });
  it('shows each stretch\'s bunched share before and after (CIV-1805), and nothing for an older summary without the shares (CIV-1814 item 41)', async () => {
    render(<MemoryRouter initialEntries={['/apps/live/ttc']}><Routes><Route path="/apps/live/:agency" element={<LiveAgencyPage />} /></Routes></MemoryRouter>);
    const bunching = within(await screen.findByRole('region', { name: 'Where Bunching Forms' }));
    expect(bunching.getByRole('columnheader', { name: /Increase/ })).toBeTruthy();
    expect(bunching.getByText('10% → 41%')).toBeTruthy();
    expect(bunching.queryByText('+33 pt')).toBeNull();
    const delays = within(screen.getByRole('region', { name: 'Lateness' }));
    expect(delays.getByText('2.4 min')).toBeTruthy();
  });
  it('keeps how this is measured open, with no disclosure to click', async () => {
    const { container } = render(<MemoryRouter initialEntries={['/apps/live/ttc']}><Routes><Route path="/apps/live/:agency" element={<LiveAgencyPage />} /></Routes></MemoryRouter>);
    await screen.findByRole('region', { name: 'Where Bunching Forms' });
    expect(container.querySelector('details')).toBeNull();
    expect(container.querySelector('#agency-method')).toBeTruthy();
  });
  it('never shows another agency\'s figures under this agency\'s name (#1486)', async () => {
    // The answer is TTC's file, asked for MiWay (a local stub serving one file for every agency).
    render(<MemoryRouter initialEntries={['/apps/live/miway']}><Routes><Route path="/apps/live/:agency" element={<LiveAgencyPage />} /></Routes></MemoryRouter>);
    // CIV-5810: MiWay is recorded, so the page says Live is recording it, never "doesn’t cover any".
    expect(await screen.findByText(/^Live is recording .*\. Its figures show once a week has \d+ days of good recordings\.$/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Where Bunching Forms' })).toBeNull();
  });
});

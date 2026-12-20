import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import History, { type AgencyHistory } from '../../History';
import { HistoryMapOverlayProvider } from '../../../context/HistoryMapOverlay';
import { HISTORY_BACK_TO_AGENCIES } from '../../../../shared/noticeCopy';
import { backLinkLabel } from '../../../../shared/backLinks';
import { MIN_HISTORY_DISTINCT_YEARS } from '../../../../shared/historyEligibility';

const BACK = backLinkLabel(HISTORY_BACK_TO_AGENCIES);

// CIV-6393: with History opened from a link's ?agency=, "Back to agencies" did nothing: the agency in view (the map's) opened again.
const snap = (year: number) => ({ label: `Jun ${year}`, year, weekdayHeadwayMin: 10, headwayByPeriod: { midday: 10 }, v2: { refDate: `${year}0601`, key: 'k', rep: { h: 10, p: { midday: 10 } } } });
const agency = { slug: 'a', name: 'Agency A', region: 'Somewhere', center: [-71.06, 42.36], routes: [{ routeShortName: '1', routeName: 'One', snapshots: Array.from({ length: MIN_HISTORY_DISTINCT_YEARS }, (_, i) => snap(2015 + i)) }] } as unknown as AgencyHistory;

afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

describe('History "Back to agencies" (CIV-6393)', () => {
  it('goes back to the chooser when the agency came from the link', async () => {
    window.history.replaceState(null, '', '/apps/history?agency=a&year=2016');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [agency] })));
    const { container, getByRole } = render(<HistoryMapOverlayProvider><History active initialAgencySlug="a" view={{ period: 'midday', maxHeadway: Infinity, day: 'Weekday' }} query="" searchFocused={false} setQuery={() => {}} /></HistoryMapOverlayProvider>);
    await waitFor(() => expect(container.textContent).toContain(BACK));
    fireEvent.click(getByRole('button', { name: new RegExp(BACK) }));
    await new Promise(r => setTimeout(r, 50));
    expect(container.textContent).not.toContain(BACK);
  });
});

// CIV-8041: the live site's corner shows the number of routes drawn, and no number before the lines are in.
import type { ComponentProps } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LiveVehiclesMapOverlayProvider } from '../../../context/LiveVehiclesMapOverlay';
import { PageMapOverlayProvider } from '../../../context/PageMapOverlay';
import { networksFailedText, noRoutesMatchText } from '../../../../shared/noticeCopy';
import { MapFooterRow } from '../MapFooterRow';

vi.mock('../../../components/Interval/MapAttribution', () => ({ MapAttribution: () => null }));

const row = (mapContextRouteCount: number | null, matching: number, failed: string[] = []) => {
  const props = {
    footerRowRef: { current: null }, compareActive: false, contextMetric: null, liveOverlay: null, agencies: [], drawnAgencySlugs: [], countsRowShown: true, failedSlugs: new Set(failed), listedMapErrors: null, phoneMapErrors: [],
    stats: { matching, total: 105 }, countsReady: true, showMapContext: false, mapContextRouteCount, mapContextAgencyCount: null,
  } as unknown as ComponentProps<typeof MapFooterRow>;
  render(<PageMapOverlayProvider><LiveVehiclesMapOverlayProvider><MapFooterRow {...props} /></LiveVehiclesMapOverlayProvider></PageMapOverlayProvider>);
};

it.each([[1, 105, '1', 'route'], [104, 107, '104', 'routes'], [0, 4, '0', 'routes']])('shows %i drawn, not the %i the filters keep', (drawn, matching, number, word) => {
  row(drawn, matching);
  expect(screen.getByText(number)).toBeInTheDocument();
  expect(screen.getByText(word)).toBeInTheDocument();
  expect(screen.queryByText(String(matching))).toBeNull();
});

it('shows no number before the drawn routes are counted', () => {
  row(null, 105);
  expect(screen.queryByText(/^routes?$/)).toBeNull();
});

// The ruling of January 1: the notes keep appearing exactly when they did.
it.each([[0, 4, false], [3, 0, true]])('leaves the phones\' note to the filters (%i drawn, %i kept)', (drawn, matching, shown) => {
  row(drawn, matching);
  expect(screen.queryAllByText(noRoutesMatchText())).toHaveLength(shown ? 1 : 0);
});

it('shows the routes drawn without an agency that failed to load, beside the note that says so', () => {
  row(84, 84, ['ttc']);
  expect(screen.getByText('84')).toBeInTheDocument();
  expect(screen.getAllByText(networksFailedText(1)).length).toBeGreaterThan(0);
});

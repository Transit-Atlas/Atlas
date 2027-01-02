// CIV-8040: Escape closes the "In view" list and puts focus back on the count that opened it.
import { useState, type ComponentProps } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LiveVehiclesMapOverlayProvider } from '../../../context/LiveVehiclesMapOverlay';
import { PageMapOverlayProvider } from '../../../context/PageMapOverlay';
import { MapFooterRow } from '../MapFooterRow';

vi.mock('../../../components/Interval/MapAttribution', () => ({ MapAttribution: () => null }));

function Row({ onMapEscape }: { onMapEscape: () => void }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'routes' | 'agencies'>('routes');
  const props = {
    footerRowRef: { current: null }, compareActive: false, contextMetric: null, liveOverlay: null, agencies: [], drawnAgencySlugs: [], countsRowShown: true, failedSlugs: new Set(), listedMapErrors: null, phoneMapErrors: [],
    stats: { matching: 4, total: 4 }, countsReady: true, showMapContext: true, mapContextRouteCount: 4, mapContextAgencyCount: 2,
    mapContextOpen: open, mapContextView: view, setMapContextView: setView, setMapContextOpen: setOpen,
  } as unknown as ComponentProps<typeof MapFooterRow>;
  return <div onKeyDown={onMapEscape}><PageMapOverlayProvider><LiveVehiclesMapOverlayProvider><MapFooterRow {...props} /></LiveVehiclesMapOverlayProvider></PageMapOverlayProvider><output data-testid="list">{open ? view : 'closed'}</output></div>;
}

describe('Escape with the "In view" list open', () => {
  it.each([['routes', '4 routes in view'], ['agencies', '2 agencies in view']])('closes the %s list only, and goes back to its count', (view, label) => {
    const onMapEscape = vi.fn();
    render(<Row onMapEscape={onMapEscape} />);
    const shown = () => screen.getByTestId('list').textContent;
    const count = screen.getByRole('button', { name: label });
    fireEvent.click(count);
    expect(shown()).toBe(view);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(shown()).toBe('closed');
    expect(document.activeElement).toBe(count);
    fireEvent.keyDown(count, { key: 'Escape' });
    expect(shown()).toBe('closed');
    expect(onMapEscape).toHaveBeenCalledTimes(1);
  });
});

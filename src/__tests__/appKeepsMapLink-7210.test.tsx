// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HISTORY_PATH } from '../../shared/rules/paths';

// CIV-7210: the whole app opens on History after it loaded itself again, so taking the wiring out of App fails here.
const seen = vi.hoisted(() => ({ map: null as Record<string, unknown> | null, history: null as Record<string, unknown> | null }));
// The map's stand-in reads and writes its filters with the real hooks, so the address is the real one.
vi.mock('../apps/Interval', async () => {
  const { createElement, useEffect, useState } = await import('react');
  const { useMapFilters, useFilterUrlSync } = await import('../apps/intervalView/useMapFilters');
  const MapStandIn = (props: Record<string, unknown>) => {
    const keptMapLink = props.keptMapLink as string | null;
    const { maxHeadway, periodSetting } = useMapFilters({ searchParams: new URLSearchParams(keptMapLink ?? window.location.search), keptMapLink, agencies: [], onDemandAllowed: true });
    useFilterUrlSync({ maxHeadway, periodSetting, keptMapLink });
    seen.map = { ...props, maxHeadway, periodSetting };
    return null;
  };
  // As in the browser, the map opens after App's own effects have run: opened together, App writes History's filters last and hides an overwrite.
  const OpensLater = (props: Record<string, unknown>) => {
    const [opened, setOpened] = useState(false);
    useEffect(() => { const t = setTimeout(() => setOpened(true)); return () => clearTimeout(t); }, []);
    return opened ? createElement(MapStandIn, props) : null;
  };
  return { default: OpensLater };
});
vi.mock('../apps/History', () => ({ default: (props: Record<string, unknown>) => { seen.history = props; return null; } }));
vi.mock('../../shared/config', async original => {
  const real = await original<typeof import('../../shared/config')>();
  return { ...real, FEATURES: { ...real.FEATURES, history: true } };
});

const KEPT = '?lat=43.65&lon=-79.38&z=12.00&day=Saturday&route=ttc::510&agencies=ttc&agency=ttc';
const open = async () => {
  const { default: App } = await import('../App');
  await act(async () => { render(<BrowserRouter><App /></BrowserRouter>); });
  await waitFor(() => { expect(seen.map).not.toBeNull(); expect(seen.history).not.toBeNull(); });
};

beforeEach(() => {
  seen.map = seen.history = null;
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, onchange: null, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  window.history.replaceState(null, '', `${HISTORY_PATH}?lat=43.70&lon=-79.40&z=13.00`);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the app opened on History (CIV-7210)', () => {
  it("after loading itself again: the map gets its link back and History the route's agency, for that one load", async () => {
    sessionStorage.setItem('atlas-map-link', KEPT);
    await open();
    const link = new URLSearchParams(seen.map!.keptMapLink as string);
    expect([link.get('day'), link.get('route'), link.get('agencies')]).toEqual(['Saturday', 'ttc::510', 'ttc']);
    await waitFor(() => expect(seen.history!.initialAgencySlug).toBe('ttc'));
    await waitFor(() => expect(sessionStorage.getItem('atlas-map-link')).toBeNull());
  });
  it("after loading itself again: the address keeps History's own Frequency and Time, not the map's", async () => {
    sessionStorage.setItem('atlas-map-link', `${KEPT}&h=60&p=midday`);
    window.history.replaceState(null, '', `${HISTORY_PATH}?lat=43.70&lon=-79.40&z=13.00&h=all&p=amPeak`);
    await open();
    // The link goes once the page has finished opening.
    await waitFor(() => expect(sessionStorage.getItem('atlas-map-link')).toBeNull());
    expect([seen.map!.maxHeadway, seen.map!.periodSetting]).toEqual([60, 'midday']);
    const address = new URLSearchParams(window.location.search);
    expect([address.get('h'), address.get('p')]).toEqual(['all', 'amPeak']);
  });
  it('on any other load: no link is kept', async () => {
    await open();
    expect(seen.map!.keptMapLink).toBeNull();
    expect(seen.history!.initialAgencySlug ?? null).toBeNull();
  });
});

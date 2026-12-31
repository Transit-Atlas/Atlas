import '../test/savedReads';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Studio from '../apps/studio/Studio';
import { MODE_EASE_MS } from '../components/ModeTransition';
import type { SettingsSection } from '../components/Interval/FilterPanel';
import { AGENCY_COLUMN } from '../../shared/noticeCopy';

import { PageMapOverlayProvider } from '../context/PageMapOverlay';
import { ViewportProvider } from '../context/ViewportContext';
// CIV-3188 (b): YRT has vehicles on the Live map and no weekly figures yet; the MBTA has neither here.
vi.mock('../apps/studio/useDevFile', () => ({ useDevFile: (url: string) => (url.includes('live') ? { agencies: ['ttc', 'kingston'], coverage: { ttc: { hasVehicles: true }, kingston: { hasVehicles: false }, yrt: { hasVehicles: true }, mbta: { hasVehicles: false } } } : { agencies: ['kingston', 'hamilton'] }) }));
// Each page shows the frame key Studio hands it and the key the map last framed (CIV-1925).
vi.mock('../apps/studio/Live', async () => {
  const { useStudioMapFrame } = await import('../context/StudioMapFrame');
  const { useEffect } = await import('react');
  // Live frames its drawing on mount, as PageMapLayer does with the map.
  return { default: function LiveMock() { const f = useStudioMapFrame(); useEffect(() => { f.framedMemory.current = f.frameKey; }); return <div>live panel</div>; } };
});
vi.mock('../apps/studio/Fleet', async () => {
  const { useStudioMapFrame } = await import('../context/StudioMapFrame');
  return { default: function FleetMock() { const f = useStudioMapFrame(); return <div>fleet panel <span data-testid="frame">{f.frameKey}|{f.framedMemory.current ?? ''}</span></div>; } };
});

function Where() { const l = useLocation(); return <span data-testid="where">{l.pathname + l.search}</span>; }
function setup(url: string) {
  const tabs = document.createElement('div');
  document.body.appendChild(tabs);
  render(<MemoryRouter initialEntries={[url]}><ViewportProvider><PageMapOverlayProvider><Studio agencyCatalog={[]} tabsPortal={tabs} headerPortal={null} /></PageMapOverlayProvider></ViewportProvider><Where /></MemoryRouter>);
  return tabs;
}

// #1747: with no page open, the shared Settings gear still shows in Studio's top bar, alone (the general
// settings only). The gear itself now lives in the shared bar (HeaderControls, see topBarSharedControls.test.tsx);
// Studio publishes the sections it adds to it, and with no page open there are none.
describe('Studio with no page open (#1747)', () => {
  it('publishes no Settings sections, so the shared gear shows the general settings alone', () => {
    const captured: { sections: readonly SettingsSection[] | null } = { sections: null };
    render(<MemoryRouter initialEntries={['/studio']}><ViewportProvider><PageMapOverlayProvider><Studio agencyCatalog={[]} tabsPortal={null} headerPortal={null} onSettingsSections={s => { captured.sections = s; }} /></PageMapOverlayProvider></ViewportProvider></MemoryRouter>);
    expect(screen.queryByText('live panel')).toBeNull();
    expect(captured.sections?.map(s => s.title)).toEqual([]);
  });

  it('publishes the agency section on a Fleet page, for the shared gear to show in Studio', () => {
    const captured: { sections: readonly SettingsSection[] | null } = { sections: null };
    render(<MemoryRouter initialEntries={['/studio/fleet/ttc']}><ViewportProvider><PageMapOverlayProvider><Studio agencyCatalog={[]} tabsPortal={null} headerPortal={null} onSettingsSections={s => { captured.sections = s; }} /></PageMapOverlayProvider></ViewportProvider></MemoryRouter>);
    expect(captured.sections?.map(s => s.title)).toEqual([AGENCY_COLUMN]);
  });
});

describe('Studio mode tabs toggle their panel (#1588)', () => {
  it('clicking the active tab closes its panel, stays in Studio and keeps the agency', () => {
    const tabs = setup('/studio/live/ttc');
    expect(screen.getByText('live panel')).toBeTruthy();
    vi.useFakeTimers();
    fireEvent.click(tabs.querySelector('button[aria-pressed="true"], [aria-selected="true"], button')!);
    // It fades out the way the main map's modes leave (CIV-1921), then goes.
    expect(screen.getByText('live panel').closest('.opacity-0')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(MODE_EASE_MS); });
    vi.useRealTimers();
    expect(screen.queryByText('live panel')).toBeNull();
    const where = screen.getByTestId('where').textContent!;
    expect(where).toBe('/studio');
    // The agency is kept for the next page opened (CIV-1883).
    expect(localStorage.getItem('atlas_studio_agency')).toBe('ttc');
  });

  it('a tab opens its page again after the panel is closed', () => {
    localStorage.setItem('atlas_studio_agency', 'ttc');
    const tabs = setup('/studio');
    expect(screen.queryByText('live panel')).toBeNull();
    fireEvent.click(tabs.querySelectorAll('button')[0]);
    expect(screen.getByTestId('where').textContent).toBe('/studio/live/ttc');
  });
});

describe('Studio keeps the agency (CIV-1883)', () => {
  it('switching pages keeps the agency in the address', () => {
    localStorage.clear();
    const tabs = setup('/studio/live/kingston');
    fireEvent.click(tabs.querySelectorAll('button')[1]);
    expect(screen.getByTestId('where').textContent).toBe('/studio/fleet/kingston');
  });

  it('remembers the agency across visits', () => {
    localStorage.clear();
    setup('/studio/live/kingston');
    document.body.innerHTML = '';
    setup('/studio/live');
    expect(screen.getByTestId('where').textContent).toContain('/studio');
    expect(localStorage.getItem('atlas_studio_agency')).toBe('kingston');
  });
});

describe('Studio opens with no panel (Ryan, 2026-11-18)', () => {
  it('no page in the address shows no panel, with every tab inactive', async () => {
    localStorage.clear();
    const tabs = setup('/studio');
    expect(screen.queryByText('live panel')).toBeNull();
    expect(screen.queryByText('fleet panel')).toBeNull();
    fireEvent.click(tabs.querySelectorAll('button')[0]);
    // CIV-5733: a page opened from no page mounts once the map's chips have folded away (useModeArriving).
    expect(await screen.findByText('live panel')).toBeTruthy();
  });
});

describe('A page with no data for the agency keeps it (CIV-1883)', () => {
  it('says so and lists the page\'s agencies instead of switching (CIV-2054: "No Fleet data for … yet.", "Fleet has:")', () => {
    localStorage.clear();
    setup('/studio/fleet/ttc');
    expect(screen.getByText('No Fleet data for ttc yet.')).toBeTruthy();
    expect(screen.getByText('Fleet has:')).toBeTruthy();
    expect(screen.queryByText('fleet panel')).toBeNull();
    expect(screen.getByRole('button', { name: /hamilton/i })).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe('/studio/fleet/ttc');
  });

  it('gives a Live city with no recorded figures the same note, over the map\'s Live city list with no heading (CIV-2054, CIV-3188)', () => {
    localStorage.clear();
    setup('/studio/live/mbta');
    expect(screen.getByText('No Live data for mbta yet.')).toBeTruthy();
    expect(screen.queryByText('Live has:')).toBeNull();
    expect(screen.queryByText('live panel')).toBeNull();
  });

  it('opens a Live city with vehicles and no weekly figures yet on its Live page, not the note (CIV-3188 b)', () => {
    localStorage.clear();
    setup('/studio/live/yrt');
    expect(screen.getByText('live panel')).toBeTruthy();
    expect(screen.queryByText('No Live data for yrt yet.')).toBeNull();
  });
});

describe('Studio carries the route and keeps the map across pages (CIV-1925, CIV-1921)', () => {
  it('Live on a route opens Fleet on the same route', () => {
    localStorage.clear();
    const tabs = setup('/studio/live/kingston/501');
    fireEvent.click(tabs.querySelectorAll('button')[1]);
    expect(screen.getByTestId('where').textContent).toBe('/studio/fleet/kingston/501');
  });

  it('a page switch on an agency the map already shows needs no new framing, so the map stays put', () => {
    localStorage.clear();
    const tabs = setup('/studio/live/kingston/501');
    fireEvent.click(tabs.querySelectorAll('button')[1]);
    // Fleet's frame key is the one the map last framed: PageMapLayer leaves the map where it is.
    expect(screen.getByTestId('frame').textContent).toBe('kingston:agency|kingston:agency');
  });
});

// #1763 (Ryan: "The map should keep the same position and zoom across Studio's screens unless the user moves it").
describe('Studio keeps the map where it is between its screens (#1763)', () => {
  const kingston = { slug: 'kingston', name: 'Kingston Transit', bbox: [44.1, -76.7, 44.4, -76.3] as [number, number, number, number], center: [44.23, -76.49] as [number, number] };
  function setupWith(url: string) {
    const tabs = document.createElement('div');
    document.body.appendChild(tabs);
    render(<MemoryRouter initialEntries={[url]}><ViewportProvider><PageMapOverlayProvider><Studio agencyCatalog={[kingston] as never} tabsPortal={tabs} headerPortal={null} /></PageMapOverlayProvider></ViewportProvider><Where /></MemoryRouter>);
    return tabs;
  }
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('opening a page from the main menu while the map is on that agency needs no new framing', async () => {
    localStorage.clear();
    window.history.replaceState(null, '', '/studio?lat=44.25&lon=-76.5&z=12');
    const tabs = setupWith('/studio?lat=44.25&lon=-76.5&z=12');
    fireEvent.click(tabs.querySelectorAll('button')[1]);
    expect((await screen.findByTestId('frame')).textContent).toBe('kingston:agency|kingston:agency');
  });

  it('a page switch writes the map\'s position as it is now, not where it was when Studio opened', () => {
    localStorage.clear();
    const tabs = setupWith('/studio/live/kingston?lat=44.25&lon=-76.5&z=12');
    // The map moved: PageMapLayer writes its position with history.replaceState, which the router never sees.
    window.history.replaceState(null, '', '/studio/live/kingston?lat=44.3&lon=-76.6&z=13');
    fireEvent.click(tabs.querySelectorAll('button')[1]);
    expect(screen.getByTestId('where').textContent).toBe('/studio/fleet/kingston?lat=44.3&lon=-76.6&z=13');
  });
});

describe('Studio addresses are paths (CIV-1924)', () => {
  it('an old query address opens its path and keeps the map\'s own parameters', () => {
    localStorage.clear();
    setup('/studio?page=live&agency=kingston&route=501&lat=43.6');
    expect(screen.getByTestId('where').textContent).toBe('/studio/live/kingston/501?lat=43.6');
  });

  it('an old closed-panel address opens /studio and remembers its agency', () => {
    localStorage.clear();
    setup('/studio?agency=kingston&panel=closed');
    expect(screen.getByTestId('where').textContent).toBe('/studio');
    expect(localStorage.getItem('atlas_studio_agency')).toBe('kingston');
  });
});

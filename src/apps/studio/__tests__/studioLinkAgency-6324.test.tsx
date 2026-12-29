// CIV-6324 (#2417): a Studio link to one agency opened another: with the map last on Toronto, /studio/live/brampton was rewritten to the TTC within a
// second, because the map's first known view counted as the map having been moved there (CIV-5797's follow-the-centre rule).
import '../../../test/savedReads';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { PageMapOverlayProvider } from '../../../context/PageMapOverlay';
import { ViewportProvider, useViewport } from '../../../context/ViewportContext';

vi.mock('../useDevFile', () => ({ useDevFile: () => ({ agencies: ['ttc', 'brampton', 'hamilton'] }) }));
const opened = vi.hoisted(() => ({ link: null as { pathname: string; lastView: { lat: number; lon: number } } | null }));
vi.mock('../../../components/Interval/map/mapView', async orig => ({ ...(await orig<object>()), peekFirstVisit: () => false, linkWithoutView: () => opened.link }));
// Each page says whether the map still has to go to its agency, as PageMapLayer reads it; it doesn't draw, so nothing frames.
const framing = vi.hoisted(() => async () => { const { useStudioMapFrame } = await import('../../../context/StudioMapFrame'); return { default: function Page() { const f = useStudioMapFrame(); return <span data-testid="moves">{String(f.framedMemory.current !== f.frameKey)}</span>; } }; });
vi.mock('../Live', framing);
vi.mock('../Fleet', framing);
import Studio from '../Studio';

const agency = (slug: string, bbox: [number, number, number, number]) => ({ slug, name: slug, url: '', region: 'Ontario', bbox, center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] });
const AGENCIES = [agency('ttc', [43.58, -79.64, 43.86, -79.12]), agency('brampton', [43.6, -79.9, 43.85, -79.65]), agency('hamilton', [43.1, -80.1, 43.4, -79.6])] as never;
const over = (lat: number, lon: number) => { window.history.replaceState(null, '', `${window.location.pathname}?lat=${lat}&lon=${lon}&z=12`); return { s: lat - 0.05, n: lat + 0.05, w: lon - 0.05, e: lon + 0.05 } as never; };
const TORONTO = [43.7, -79.4] as const, HAMILTON = [43.25, -79.87] as const;
let moveMap: (at: readonly [number, number]) => void = () => {};
function Map() { const { setBoundsAndZoom } = useViewport(); moveMap = at => act(() => setBoundsAndZoom(over(...at), 12)); return null; }
function Where() { return <span data-testid="where">{useLocation().pathname}</span>; }
const tree = (catalog: never) => <ViewportProvider><PageMapOverlayProvider><Map /><Studio agencyCatalog={catalog} tabsPortal={null} headerPortal={null} /></PageMapOverlayProvider><Where /></ViewportProvider>;
const open = (path: string, catalog: never = AGENCIES) => render(<MemoryRouter initialEntries={[path]}>{tree(catalog)}</MemoryRouter>);
const where = () => screen.getByTestId('where').textContent;
beforeEach(() => { localStorage.setItem('atlas_studio_agency', 'ttc'); opened.link = null; });

it.each(['/studio/live/brampton', '/studio/fleet/hamilton'])("%s stays on its agency when the map turns out to be where it was last left", path => {
  open(path);
  expect(where()).toBe(path);
  moveMap(TORONTO);
  expect(where()).toBe(path);
  moveMap([43.71, -79.41]);
  expect(where()).toBe(path);
});
it('moving the map to another agency afterwards still brings the page along (CIV-5797)', () => {
  open('/studio/live/brampton');
  moveMap(TORONTO);
  moveMap(HAMILTON);
  expect(where()).toBe('/studio/live/hamilton');
});
it('waits for the agencies too: a view known before they load is not a move', () => {
  const { rerender } = open('/studio/live/brampton', [] as never);
  moveMap(TORONTO);
  rerender(<MemoryRouter initialEntries={['/studio/live/brampton']}>{tree(AGENCIES)}</MemoryRouter>);
  expect(where()).toBe('/studio/live/brampton');
});

const lastAt = ([lat, lon]: readonly [number, number], pathname: string) => { opened.link = { pathname, lastView: { lat, lon } }; };
const moves = async () => (await screen.findByTestId('moves')).textContent;
it('a link to another agency takes the map there', async () => {
  lastAt(TORONTO, '/studio/live/hamilton');
  open('/studio/live/hamilton');
  expect(await moves()).toBe('true');
});
it('the map stays for a link with its own position, for the agency it is already on, and for a page opened from the map', async () => {
  const { unmount } = open('/studio/live/hamilton');
  expect(await moves()).toBe('false');
  unmount();
  lastAt(TORONTO, '/studio/live/ttc');
  const second = open('/studio/live/ttc');
  expect(await moves()).toBe('false');
  second.unmount();
  lastAt(TORONTO, '/');
  open('/studio/live/hamilton');
  expect(await moves()).toBe('false');
});

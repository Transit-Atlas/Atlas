// @vitest-environment jsdom
// CIV-5748, CIV-5715, CIV-5716: Studio opened on its agency with the map left on the Toronto default and nothing drawn in
// view (about 8 in 20 cold loads of /studio/live/halifax; bare /studio/live; Kingston over Toronto). Studio loads lazily and
// asked takeFirstVisit only when it first rendered; by then the map's first move had sometimes saved its default view and
// written lat/lon to the link (useViewSync), so the visit no longer read as a first one and Studio never framed its agency.
// Whether the visit opened with a view of its own is now read when mapView loads, before the map can move.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveView } from '../../../../utils/regionView';

const load = async () => { vi.resetModules(); return import('../mapView'); };

describe('a first visit is decided before the map moves (CIV-5748)', () => {
  beforeEach(() => { localStorage.clear(); window.history.replaceState(null, '', '/studio/live/halifax?day=Weekday&p=midday'); });

  it('the map saving its default view and writing lat/lon before Studio asks does not take the first visit away', async () => {
    const { takeFirstVisit } = await load();
    // The map's first moveend (useViewSync), before the lazily loaded Studio renders.
    saveView(43.65, -79.38, 11);
    window.history.replaceState(null, '', '/studio/live/halifax?day=Weekday&p=midday&lat=43.65&lon=-79.38&z=11');
    expect(takeFirstVisit()).toBe(true);
    // Answered true once: every mode opened after it leaves the map where it is.
    expect(takeFirstVisit()).toBe(false);
  });

  it('reading it while rendering does not use it up: a render React throws away cannot take it from the one that sticks', async () => {
    const { peekFirstVisit, takeFirstVisit } = await load();
    expect(peekFirstVisit()).toBe(true);
    expect(peekFirstVisit()).toBe(true);
    expect(takeFirstVisit()).toBe(true);
    expect(peekFirstVisit()).toBe(false);
  });

  it('a link without a map position remembers where the map was last left, read before the map moves (CIV-6324)', async () => {
    expect((await load()).linkWithoutView()).toBeNull(); // nothing saved: a first visit
    saveView(43.65, -79.38, 11);
    const { linkWithoutView } = await load();
    window.history.replaceState(null, '', '/studio/live/ttc?lat=43.65&lon=-79.38&z=11');
    expect(linkWithoutView()).toMatchObject({ pathname: '/studio/live/halifax', lastView: { lat: 43.65, lon: -79.38 } });
    expect((await load()).linkWithoutView()).toBeNull(); // the link has its own
  });

  it('Studio peeks while rendering and takes it only in an effect', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const src = readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'apps', 'studio', 'Studio.tsx'), 'utf8');
    expect(src).toMatch(/userPicked\.current = peekFirstVisit\(\)/);
    expect(src).toMatch(/useEffect\(\(\) => \{ takeFirstVisit\(\); \}, \[\]\)/);
    expect(src).not.toMatch(/= takeFirstVisit\(\)/);
  });

  it('a view in the link, or one saved from an earlier visit, is not a first visit', async () => {
    window.history.replaceState(null, '', '/studio/live/halifax?lat=44.67&lon=-63.64&z=10.9');
    expect((await load()).takeFirstVisit()).toBe(false);
    window.history.replaceState(null, '', '/studio/live/halifax');
    saveView(44.67, -63.64, 10.9);
    expect((await load()).takeFirstVisit()).toBe(false);
  });

  it('the main map imports mapView eagerly, so it loads before the map can move', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const read = (...p: string[]) => readFileSync(join(import.meta.dirname, '..', ...p), 'utf8');
    expect(read('..', 'MapCanvas.tsx')).toMatch(/^import \{ useSelectionFraming \} from '\.\/map\/useSelectionFraming';$/m);
    expect(read('useSelectionFraming.ts')).toMatch(/^import .* from '\.\/mapView';$/m);
  });
});

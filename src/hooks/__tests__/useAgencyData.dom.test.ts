import { renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Agency } from '../../App';
import type { ViewportBounds } from '../useIntervalStats';

const fetchAgencyGeo = vi.fn();
const fetchAgencyGeoForDay = vi.fn();
const fetchAgencyGeoOtherDays = vi.fn();
/** CIV-5061: the collections a test hands back as one day's data. */
const dayOnly = new WeakMap<object, string>();

class AgencyFileNotFoundError extends Error {}

vi.mock('../../lib/agencyGeo', () => ({
  AgencyFileNotFoundError,
  fetchAgencyGeo: (...args: unknown[]) => fetchAgencyGeo(...args),
  fetchAgencyGeoForDay: (...args: unknown[]) => fetchAgencyGeoForDay(...args),
  fetchAgencyGeoOtherDays: (...args: unknown[]) => fetchAgencyGeoOtherDays(...args),
  agencyGeoDayOnly: (data: object) => dayOnly.get(data) ?? null,
  getCachedAgencyGeo: () => undefined,
  fetchAgencyCorridors: vi.fn(),
  getCachedAgencyCorridors: () => undefined,
}));

const { useAgencyData } = await import('../useAgencyData');

function agency(slug: string, lat = 43.65, lon = -79.38): Agency {
  return { slug, name: slug, center: [lat, lon], url: `https://example.test/${slug}.json` };
}

const viewport: ViewportBounds = { s: 43, w: -80, n: 44, e: -79 };
const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

describe('useAgencyData failure handling', () => {
  beforeEach(() => {
    fetchAgencyGeo.mockReset();
  });

  it('retries a failed agency fetch once before marking it failed, and does not mark a fetch that succeeds on retry', async () => {
    fetchAgencyGeo.mockRejectedValueOnce(new Error('network down'));
    fetchAgencyGeo.mockResolvedValueOnce(emptyFc);

    // Stable reference across re-renders -- an inline array literal here would get
    // recreated every render and retrigger useAgencyData's [agencies]-keyed reset effect.
    const agencies = [agency('good-agency')];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.failedSlugs.has('good-agency')).toBe(false);
    expect(result.current.layers['good-agency']).toBeDefined();
  });

  it('marks an agency as failed only after both the initial attempt and the retry fail', async () => {
    fetchAgencyGeo.mockRejectedValue(new Error('still down'));

    const agencies = [agency('bad-agency')];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.failedSlugs.has('bad-agency')).toBe(true));

    expect(result.current.layers['bad-agency']).toBeUndefined();
    // loadedCount must reach requestedCount exactly once per agency, not once per attempt --
    // otherwise isLoading desyncs and either gets stuck true or flips false too early.
    expect(result.current.loadedCount).toBe(result.current.requestedCount);
    expect(result.current.isLoading).toBe(false);
  });

  it('does not double-count loadedCount against requestedCount when a retry occurs', async () => {
    fetchAgencyGeo
      .mockRejectedValueOnce(new Error('flaky'))
      .mockResolvedValueOnce(emptyFc)
      .mockResolvedValueOnce(emptyFc);

    const agencies = [agency('flaky-agency'), agency('fine-agency', 43.66, -79.37)];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.requestedCount).toBe(2);
    expect(result.current.loadedCount).toBe(2);
  });

  it('ignores completions from an agency load session that was replaced', async () => {
    let resolveOld!: (value: GeoJSON.FeatureCollection) => void;
    fetchAgencyGeo.mockImplementation((requestedAgency: Agency) => {
      if (requestedAgency.slug === 'old-agency') {
        return new Promise<GeoJSON.FeatureCollection>(resolve => { resolveOld = resolve; });
      }
      return Promise.resolve(emptyFc);
    });

    const { result, rerender } = renderHook(
      ({ agencies }: { agencies: Agency[] }) => useAgencyData(agencies, viewport),
      { initialProps: { agencies: [agency('old-agency')] } },
    );

    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(1));
    rerender({ agencies: [agency('new-agency')] });

    await waitFor(() => expect(result.current.loadedCount).toBe(1));
    expect(result.current.requestedCount).toBe(1);

    resolveOld(emptyFc);
    await waitFor(() => expect(result.current.loadedCount).toBe(1));
    expect(result.current.requestedCount).toBe(1);
    expect(result.current.layers['old-agency']).toBeUndefined();
  });

  it('limits data-saver mode to one nearby agency and prioritizes the selected agency', async () => {
    fetchAgencyGeo.mockResolvedValue(emptyFc);
    const agencies = [
      agency('nearby', 43.65, -79.38),
      agency('also-nearby', 43.66, -79.37),
      agency('selected-away', 45.32, -75.69),
    ];

    const { result, rerender } = renderHook(
      ({ selectedAgencySlug }: { selectedAgencySlug?: string | null }) => useAgencyData(agencies, viewport, {
        dataSaver: true,
        selectedAgencySlug,
      }),
      { initialProps: { selectedAgencySlug: null as string | null } },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(fetchAgencyGeo).toHaveBeenCalledTimes(1);
    expect(fetchAgencyGeo).toHaveBeenCalledWith(expect.objectContaining({ slug: 'nearby' }));

    rerender({ selectedAgencySlug: 'selected-away' });
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(2));
    expect(fetchAgencyGeo).toHaveBeenLastCalledWith(expect.objectContaining({ slug: 'selected-away' }));
  });

  it('holds viewport agencies back until the load gate opens, then starts with one at a time', async () => {
    const resolvers: Array<() => void> = [];
    fetchAgencyGeo.mockImplementation(() => new Promise<GeoJSON.FeatureCollection>(resolve => { resolvers.push(() => resolve(emptyFc)); }));
    const agencies = [agency('a', 43.65, -79.38), agency('b', 43.66, -79.37), agency('c', 43.67, -79.36)];

    const { result, rerender } = renderHook(
      ({ open }: { open: boolean }) => useAgencyData(agencies, viewport, { viewportLoadOpen: open }),
      { initialProps: { open: false } },
    );

    await waitFor(() => expect(result.current.requestedCount).toBe(3));
    expect(fetchAgencyGeo).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(true);

    rerender({ open: true });
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(1));
    expect(fetchAgencyGeo).toHaveBeenCalledTimes(1);
    resolvers.shift()!();
    await waitFor(() => expect(result.current.loadedCount).toBe(1));
  });

  it('fetches a priority agency at once, even from outside the viewport, and promotes a waiting one', async () => {
    fetchAgencyGeo.mockResolvedValue(emptyFc);
    const agencies = [agency('near', 43.65, -79.38), agency('far', 45.32, -75.69)];

    const { rerender } = renderHook(
      ({ priority }: { priority: string[] }) => useAgencyData(agencies, viewport, { viewportLoadOpen: false, priorityAgencySlugs: priority }),
      { initialProps: { priority: [] as string[] } },
    );
    expect(fetchAgencyGeo).not.toHaveBeenCalled();

    rerender({ priority: ['far'] });
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledWith(expect.objectContaining({ slug: 'far' })));

    rerender({ priority: ['far', 'near'] });
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledWith(expect.objectContaining({ slug: 'near' })));
  });

  it('loads the viewport right away when it is marked urgent', async () => {
    fetchAgencyGeo.mockResolvedValue(emptyFc);
    const agencies = [agency('near', 43.65, -79.38)];
    renderHook(() => useAgencyData(agencies, viewport, { viewportLoadOpen: false, urgentViewport: true }));
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(1));
  });

  it('drops the backlog of a view the map has left, and keeps the loading count to the current view', async () => {
    fetchAgencyGeo.mockImplementation(() => new Promise<GeoJSON.FeatureCollection>(() => {}));
    const toronto = [agency('t1', 43.65, -79.38), agency('t2', 43.66, -79.37)];
    const ottawa = [agency('o1', 45.42, -75.7)];
    const agencies = [...toronto, ...ottawa];
    const ottawaView: ViewportBounds = { s: 45, w: -76, n: 46, e: -75 };

    const { result, rerender } = renderHook(
      ({ bounds }: { bounds: ViewportBounds }) => useAgencyData(agencies, bounds, { viewportLoadOpen: false }),
      { initialProps: { bounds: viewport } },
    );
    await waitFor(() => expect(result.current.requestedCount).toBe(2));

    rerender({ bounds: ottawaView });
    await waitFor(() => expect(result.current.requestedCount).toBe(1));
    expect(fetchAgencyGeo).not.toHaveBeenCalled();
  });

  it('widens the low-priority queue after the first fetch settles', async () => {
    const resolvers: Array<() => void> = [];
    fetchAgencyGeo.mockImplementation(() => new Promise<GeoJSON.FeatureCollection>(resolve => { resolvers.push(() => resolve(emptyFc)); }));
    const agencies = ['a', 'b', 'c', 'd', 'e'].map((slug, i) => agency(slug, 43.65 + i * 0.01, -79.38));
    renderHook(() => useAgencyData(agencies, viewport, { viewportLoadOpen: true }));
    // Open gate and nothing else loading: the first one goes alone.
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(1));
    resolvers.shift()!();
    await waitFor(() => expect(fetchAgencyGeo).toHaveBeenCalledTimes(4));
  });

  // #1899: Ontario Northland is hidden and was never published, so the dev map's "1 agency couldn't load" pill was wrong.
  it('does not count a hidden agency with no published route file as failed, and does not retry it', async () => {
    fetchAgencyGeo.mockRejectedValue(new AgencyFileNotFoundError('ontario-northland geo 404'));
    const agencies = [{ ...agency('ontario-northland'), shows: 'mac' as const }];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(result.current.unpublishedSlugs.has('ontario-northland')).toBe(true));
    expect(fetchAgencyGeo).toHaveBeenCalledTimes(1);
    expect(result.current.failedSlugs.size).toBe(0);
    expect(result.current.isLoading).toBe(false);
  });

  it('still counts a public agency whose route file is missing as failed (#757, #759)', async () => {
    fetchAgencyGeo.mockRejectedValue(new AgencyFileNotFoundError('ttc geo 404'));
    const agencies = [agency('ttc')];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(result.current.failedSlugs.has('ttc')).toBe(true));
    expect(result.current.unpublishedSlugs.size).toBe(0);
  });

  it('still counts a hidden agency as failed when its load fails for another reason', async () => {
    fetchAgencyGeo.mockRejectedValue(new Error('network down'));
    const agencies = [{ ...agency('hidden-agency'), shows: 'mac' as const }];
    const { result } = renderHook(() => useAgencyData(agencies, viewport));

    await waitFor(() => expect(result.current.failedSlugs.has('hidden-agency')).toBe(true));
    expect(fetchAgencyGeo).toHaveBeenCalledTimes(2);
  });
});

// CIV-4184 (#2188): agencies that finish loading close together (search prefetches while typing) join the map in one update,
// so the layers object (and every filter, overlay and map style reading it) changes once, not once per agency.
describe('agencies finishing together join the map in one update', () => {
  beforeEach(() => {
    fetchAgencyGeo.mockReset();
  });

  it('three agencies resolving a few ms apart change the layers object once, and loading ends with their routes in', async () => {
    // Each fetch lands in its own task, as real network responses do, so React can't fold them into one render by itself.
    let delay = 0;
    fetchAgencyGeo.mockImplementation(() => { delay += 15; const ms = delay; return new Promise(resolve => setTimeout(() => resolve(emptyFc), ms)); });
    const agencies = [agency('a1'), agency('a2', 43.66, -79.37), agency('a3', 43.67, -79.36)];
    const seen: object[] = [];
    const { result } = renderHook(() => {
      const data = useAgencyData(agencies, viewport, { urgentViewport: true });
      if (Object.keys(data.layers).length > 0 && seen.at(-1) !== data.layers) seen.push(data.layers);
      return data;
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(Object.keys(result.current.layers).sort()).toEqual(['a1', 'a2', 'a3']);
    // One update holding all three, not one per agency.
    expect(seen.length).toBe(1);
  });
});

// CIV-5061 (Ryan, picked 1): the regular map reads the viewport's agencies for its one day; their other days are read only
// when needed (another day, a card waiting for the agency), counted as loading so the view never shows a short list.
describe('one day first, the other days when needed (CIV-5061)', () => {
  const oneAgency = [agency('a1')];
  const weekdayOnly = () => { const fc = { type: 'FeatureCollection' as const, features: [] }; dayOnly.set(fc, 'Weekday'); return fc; };
  beforeEach(() => {
    fetchAgencyGeo.mockReset();
    fetchAgencyGeoForDay.mockReset();
    fetchAgencyGeoOtherDays.mockReset();
  });

  it('reads one day for the viewport and nothing more until something needs the agency', async () => {
    const all = { type: 'FeatureCollection' as const, features: [] };
    fetchAgencyGeoForDay.mockResolvedValue(weekdayOnly());
    fetchAgencyGeoOtherDays.mockResolvedValue(all);
    const { result, rerender } = renderHook(({ priority }) => useAgencyData(oneAgency, viewport, { urgentViewport: true, days: ['Weekday'], priorityAgencySlugs: priority }), { initialProps: { priority: [] as string[] } });
    await waitFor(() => expect(result.current.layers.a1).toBeDefined());
    expect(fetchAgencyGeoForDay).toHaveBeenCalledWith(expect.objectContaining({ slug: 'a1' }), 'Weekday');
    expect(fetchAgencyGeo).not.toHaveBeenCalled();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(fetchAgencyGeoOtherDays).not.toHaveBeenCalled();
    rerender({ priority: ['a1'] });
    await waitFor(() => expect(result.current.layers.a1).toBe(all));
    expect(fetchAgencyGeoOtherDays).toHaveBeenCalledTimes(1);
  });

  it('switching day reads the other days at once, shown as loading', async () => {
    fetchAgencyGeoForDay.mockResolvedValue(weekdayOnly());
    let finish!: (fc: GeoJSON.FeatureCollection) => void;
    fetchAgencyGeoOtherDays.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const { result, rerender } = renderHook(({ days }) => useAgencyData(oneAgency, viewport, { urgentViewport: true, days }), { initialProps: { days: ['Weekday'] as const as readonly ('Weekday' | 'Saturday')[] } });
    await waitFor(() => expect(result.current.layers.a1).toBeDefined());
    rerender({ days: ['Saturday'] });
    await waitFor(() => expect(fetchAgencyGeoOtherDays).toHaveBeenCalledTimes(1));
    expect(result.current.isLoading).toBe(true);
    finish({ type: 'FeatureCollection', features: [] });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
  });

  it('reads whole agencies when the view needs several days', async () => {
    fetchAgencyGeo.mockResolvedValue(emptyFc);
    const { result } = renderHook(() => useAgencyData(oneAgency, viewport, { urgentViewport: true }));
    await waitFor(() => expect(result.current.layers.a1).toBeDefined());
    expect(fetchAgencyGeoForDay).not.toHaveBeenCalled();
  });
});

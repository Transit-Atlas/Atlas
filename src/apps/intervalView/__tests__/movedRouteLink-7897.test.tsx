import { useState } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import embark from '../../../../config/agencies/embark.json';
import yolobus from '../../../../config/agencies/yolobus.json';
import { buildAgencyCatalog } from '../../../../shared/agencyCatalog';
import type { Agency } from '../../../App';
import type { DayType } from '../../../hooks/useIntervalStats';
import { useMissingSelection } from '../useSelectionState';

vi.mock('../../../hooks/useOnDemandData', async original => ({ ...(await original<object>()), useOnDemandServiceSlugs: () => null }));
vi.mock('../../../hooks/useMissingLinkCard', () => ({ useMissingLinkCard: () => ({ missing: null, dismiss: () => {} }) }));

const EDMOND = { 1: 'citylink-edmond', 2: 'citylink-edmond', '100X': 'citylink-edmond' };
const agencies = [
  { slug: 'embark', shownUnder: EDMOND }, { slug: 'citylink-edmond' }, { slug: 'yolobus', shownUnder: { 138: 'sacrt' } }, { slug: 'sacrt' }, { slug: 'other' },
] as unknown as Agency[];
const line = (routeId: string, routeShortName: string, routeLongName = '', day = 'Weekday') => ({ type: 'Feature', geometry: null, properties: { routeId, routeShortName, routeLongName, day } });
const file = (...features: object[]) => ({ type: 'FeatureCollection', features }) as unknown as GeoJSON.FeatureCollection;
const layers = {
  embark: file(line('rt-7', '7')),
  'citylink-edmond': file(line('6048', '', 'Route 2'), line('6053', '', 'Route 100X Expresslink'), line('6099', '', 'Route 9')),
  yolobus: file(line('42A', '42A')),
  sacrt: file(line('138', '138'), line('001', '1')),
  other: file(line('1', '1')),
};

let pick: (route: string | null) => void;
function open(link: string, { files = layers, list = agencies, day = 'Weekday' as DayType }: { files?: Record<string, GeoJSON.FeatureCollection>; list?: Agency[]; day?: DayType } = {}) {
  const onMovedRoute = vi.fn();
  const hook = renderHook(({ now }) => {
    const [route, setRoute] = useState<string | null>(link);
    const { missingRoute } = useMissingSelection({
      agencies: list, allAgencies: undefined, selectedRoute: route, selectedStop: null, selectedAgencySlug: null, searchFocused: false, onDemandStopAgencySlug: null,
      layers: now, day, clearMapSelection: () => setRoute(null), onLiveRouteSelected: undefined, setSelectedRoute: setRoute, setSelectedStop: () => {}, setOnDemandStopAgencySlug: () => {}, onMovedRoute,
    });
    pick = setRoute;
    return { route, missingRoute };
  }, { initialProps: { now: files } });
  return { ...hook, onMovedRoute };
}

const stop = (stopId: string, ...routeIds: string[]) => ({ type: 'Feature', geometry: null, properties: { stopId, routeIds } });
const withStops = {
  ...layers,
  embark: file(line('rt-7', '7'), stop('5', 'rt-7')),
  'citylink-edmond': file(...layers['citylink-edmond'].features, stop('160501', '6048'), stop('900', '6099')),
};
function openStop(link: string) {
  const onMovedRoute = vi.fn();
  const hook = renderHook(() => {
    const [at, setStop] = useState<string | null>(link);
    useMissingSelection({
      agencies, allAgencies: undefined, selectedRoute: null, selectedStop: at, selectedAgencySlug: null, searchFocused: false, onDemandStopAgencySlug: null,
      layers: withStops, day: 'Weekday', clearMapSelection: () => {}, onLiveRouteSelected: undefined, setSelectedRoute: () => {}, setSelectedStop: setStop, setOnDemandStopAgencySlug: () => {}, onMovedRoute,
    });
    return at;
  });
  return { ...hook, onMovedRoute };
}

describe('a link to a stop only a moved route used (CIV-7897)', () => {
  it('opens the same stop under the agency showing the route', async () => {
    const { result, onMovedRoute } = openStop('embark::160501');
    await waitFor(() => expect(result.current).toBe('citylink-edmond::160501'));
    expect(onMovedRoute.mock.calls).toEqual([['citylink-edmond']]);
  });
  it.each([['still at its own agency', 'embark::5'], ['with the same ID there but no moved route', 'embark::900'], ['at neither agency', 'embark::77'], ['at an agency that shares no routes', 'other::160501']])('a stop %s stays as linked', async (_, link) => {
    const { result, onMovedRoute } = openStop(link);
    await waitFor(() => expect(result.current).toBe(link));
    expect(onMovedRoute).not.toHaveBeenCalled();
  });
});

describe('a link to a route that moved to another agency (CIV-7897)', () => {
  it.each([['embark::6048', 'citylink-edmond::6048'], ['embark::6053', 'citylink-edmond::6053'], ['yolobus::138', 'sacrt::138']])('%s opens %s', async (link, at) => {
    const { result, onMovedRoute } = open(link);
    await waitFor(() => expect(result.current).toEqual({ route: at, missingRoute: null }));
    expect(onMovedRoute.mock.calls).toEqual([[at.split('::')[0]]]);
  });
  it('waits for the other agency to load', async () => {
    const { 'citylink-edmond': edmond, ...rest } = layers;
    const { result, rerender } = open('embark::6048', { files: rest });
    await waitFor(() => expect(result.current).toEqual({ route: 'citylink-edmond::6048', missingRoute: null }));
    rerender({ now: { ...rest, 'citylink-edmond': edmond } });
    await waitFor(() => expect(result.current).toEqual({ route: 'citylink-edmond::6048', missingRoute: null }));
  });
  it.each([
    ['a route that is gone everywhere', 'embark::5000'],
    ['another route with the same ID at the other agency', 'embark::6099'],
    ['an agency that shares no routes', 'other::6048'],
    ['the other way round', 'sacrt::42A'],
  ])('%s is still not found, under its own agency', async (_, link) => {
    const { result, onMovedRoute } = open(link);
    await waitFor(() => expect(result.current).toEqual({ route: null, missingRoute: expect.objectContaining({ key: link, found: false }) }));
    expect(onMovedRoute).not.toHaveBeenCalled();
  });
  it('that is not found leaves the other agency’s route with that ID free to open next', async () => {
    const { result } = open('embark::6099');
    await waitFor(() => expect(result.current.missingRoute).toEqual(expect.objectContaining({ key: 'embark::6099' })));
    act(() => pick('citylink-edmond::6099'));
    await waitFor(() => expect(result.current.route).toBe('citylink-edmond::6099'));
  });
  it('stays where it is while its own agency still shows it, or the other agency is not on the map', async () => {
    const kept = open('embark::6048', { files: { ...layers, embark: file(line('6048', '2')) } });
    expect(kept.result.current).toEqual({ route: 'embark::6048', missingRoute: null });
    const hidden = open('embark::6048', { list: agencies.filter(a => a.slug !== 'citylink-edmond') });
    await waitFor(() => expect(hidden.result.current.missingRoute).toEqual(expect.objectContaining({ key: 'embark::6048', found: false })));
  });
  it('says there is no service that day where the moved route has none', async () => {
    const { result } = open('embark::6048', { day: 'Sunday' });
    await waitFor(() => expect(result.current).toEqual({ route: null, missingRoute: expect.objectContaining({ key: 'citylink-edmond::6048', found: true }) }));
  });
  it('the list the map reads carries the agency settings’ own list', () => {
    const source = [embark, yolobus] as unknown as Array<Record<string, unknown>>;
    expect(buildAgencyCatalog(source, 'public').agencies.map(a => a.shownUnder)).toEqual(source.map(a => a.shownUnder));
    expect(yolobus.shownUnder).toEqual({ 138: 'sacrt' });
  });
});

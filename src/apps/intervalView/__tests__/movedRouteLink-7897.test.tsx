import { useState } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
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

function open(link: string, { files = layers, list = agencies, day = 'Weekday' as DayType }: { files?: Record<string, GeoJSON.FeatureCollection>; list?: Agency[]; day?: DayType } = {}) {
  return renderHook(({ now }) => {
    const [route, setRoute] = useState<string | null>(link);
    const { missingRoute } = useMissingSelection({
      agencies: list, allAgencies: undefined, selectedRoute: route, selectedStop: null, selectedAgencySlug: null, searchFocused: false, onDemandStopAgencySlug: null,
      layers: now, day, clearMapSelection: () => setRoute(null), onLiveRouteSelected: undefined, setSelectedRoute: setRoute, setOnDemandStopAgencySlug: () => {},
    });
    return { route, missingRoute };
  }, { initialProps: { now: files } });
}

describe('a link to a route that moved to another agency (CIV-7897)', () => {
  it.each([['embark::6048', 'citylink-edmond::6048'], ['embark::6053', 'citylink-edmond::6053'], ['yolobus::138', 'sacrt::138']])('%s opens %s', async (link, at) => {
    const { result } = open(link);
    await waitFor(() => expect(result.current).toEqual({ route: at, missingRoute: null }));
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
    const { result } = open(link);
    await waitFor(() => expect(result.current).toEqual({ route: null, missingRoute: expect.objectContaining({ key: link, found: false }) }));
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

// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stopRoutePeriodBit } from '../../../../../shared/stopRoutePeriods';
import { leavingHoursText } from '../../../../../shared/leavingHours';
import { stopCardDataProps, useStopCardData } from '../useStopCardData';

const file = vi.hoisted(() => ({ now: null as unknown, asked: 0 }));
vi.mock('../../../../lib/agencyGeo', () => ({ fetchAgencyStopEdges: () => { file.asked++; return Promise.resolve(file.now); } }));

// CIV-6818: Big Blue Bus 7 at Wilshire/Western, weekday evening: every bus ends its trip there. The route has 2 trips from 7-8 PM elsewhere.
const layers = { bigbluebus: { type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'Point', coordinates: [-118.309, 34.062] }, properties: { stopId: '1301', stopName: 'Western NB & Wilshire FS', agencySlug: 'bigbluebus', routeIds: ['4104'], routePeriodBits: [stopRoutePeriodBit('Weekday', 'evening')] } },
  { type: 'Feature', geometry: { type: 'LineString', coordinates: [[-118.4, 34], [-118.309, 34.062]] }, properties: { routeId: '4104', routeShortName: '7', agencySlug: 'bigbluebus', day: 'Weekday', directionId: 0, headsign: 'Rimpau', routeType: 3, tier: 'span', stopOrder: ['1', '1301'], departuresByHour: { 19: 2 }, headwayByPeriod: { evening: 30 }, routeFilterHeadwayByPeriod: { evening: null }, routeRunsByPeriod: { evening: false } } },
] } } as unknown as Record<string, GeoJSON.FeatureCollection>;
const agencies: never[] = [];
const open = (edges: unknown) => {
  file.now = edges;
  const { result } = renderHook(() => useStopCardData({ layers, selectedStop: 'bigbluebus::1301', currentDay: 'Weekday', period: 'evening', agencies, stopAgencyFilter: null }));
  return () => { const props = stopCardDataProps(result.current); return { none: props.noPickups, lines: props.stopRoutes.map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')) }; };
};
const saved = (text: string) => ({ version: 1, edges: {}, leaving: { 4104: { 1301: [text, '', ''] } } });
beforeEach(() => { file.now = null; file.asked = 0; });

describe('a stop card line with no figure, from the agency\'s file to the card (CIV-7449)', () => {
  it('says no routes pick up where buses come and none leave, never that none stop', async () => {
    const card = open(saved(''));
    await waitFor(() => expect(card()).toEqual({ none: true, lines: [] }));
  });
  it('gives the buses that leave this stop where the route\'s words name another hour, and those words until the file arrives', async () => {
    const card = open(saved(leavingHoursText([20 * 60 + 5])));
    expect(card()).toEqual({ none: false, lines: ['2 trips from 7–8 PM'] });
    await waitFor(() => expect(card()).toEqual({ none: false, lines: ['1 trip from 8–9 PM'] }));
  });
  it('keeps the route\'s words where a bus leaves in the hour they name, and where the file can\'t be read', async () => {
    for (const edges of [saved(leavingHoursText([19 * 60 + 5])), null]) {
      const card = open(edges);
      await new Promise(done => setTimeout(done, 20));
      expect(card()).toEqual({ none: false, lines: ['2 trips from 7–8 PM'] });
    }
  });
  it('asks for a file that failed once on that card, and again when another card opens', async () => {
    const point = layers.bigbluebus.features[0];
    const two = { bigbluebus: { ...layers.bigbluebus, features: [...layers.bigbluebus.features, { ...point, geometry: { type: 'Point', coordinates: [-118.5, 34.2] }, properties: { ...point.properties, stopId: '1302', stopName: 'Elsewhere' } }] } } as typeof layers;
    const { rerender } = renderHook(({ stop, day }) => useStopCardData({ layers: two, selectedStop: `bigbluebus::${stop}`, currentDay: day, period: 'evening', agencies: [], stopAgencyFilter: null }), { initialProps: { stop: '1301', day: 'Weekday' as 'Weekday' | 'Saturday' } });
    await new Promise(done => setTimeout(done, 20));
    rerender({ stop: '1301', day: 'Saturday' });
    expect(file.asked).toBe(1);
    rerender({ stop: '1302', day: 'Saturday' });
    expect(file.asked).toBe(2);
  });
  it('keeps today\'s words where the file was read and this stop\'s hours aren\'t known', async () => {
    const card = open({ version: 1, edges: {}, leaving: {} });
    await waitFor(() => expect(card()).toEqual({ none: false, lines: ['2 trips from 7–8 PM'] }));
  });
  // CIV-7668: BART's Dublin / Pleasanton. This platform's trains end here; the other platform, too far away for the card to read, has trains leaving.
  it.each([
    ['another platform the card doesn\'t read (a line leaves from both to the same place)', '1302', 'apart', 1, { none: false, lines: ['2 trips from 7–8 PM'] }],
    ['another platform the card reads, with a train leaving', '1302', 'joined', 1, { none: false, lines: ['1 trip from 8–9 PM'] }],
    ['no other platform', null, 'joined', 1, { none: true, lines: [] }],
    ['only the stop across the road at a street corner', '1302', 'joined', 3, { none: true, lines: [] }],
  ] as const)('a station with %s', async (_, other, how, routeType, says) => {
    const [stop, line] = layers.bigbluebus.features;
    const at = (stopId: string, lat: number, stopName: string) => ({ ...stop, geometry: { type: 'Point', coordinates: [-118.309, lat] }, properties: { ...stop.properties, stopId, stopName, parentStation: 'DUBL', parentStationName: 'Dublin / Pleasanton' } });
    const two = { bigbluebus: { type: 'FeatureCollection', features: [at('1301', 34.062, 'Dublin / Pleasanton'), ...(other ? [at(other, 34.0721, 'Dublin / Pleasanton')] : []), { ...line, properties: { ...line.properties, routeType } }, ...(how === 'apart' ? [{ ...line, properties: { ...line.properties, routeType, day: 'Saturday', stopHeadways: { 1301: 20, 1302: 20 } } }] : [])] } } as unknown as typeof layers;
    file.now = { version: 1, edges: {}, leaving: { 4104: { 1301: ['', '', ''], ...(other ? { [other]: [leavingHoursText([20 * 60 + 5]), '', ''] } : {}) } } };
    const { result } = renderHook(() => useStopCardData({ layers: two, selectedStop: 'bigbluebus::1301', currentDay: 'Weekday', period: 'evening', agencies, stopAgencyFilter: null }));
    await waitFor(() => { const p = stopCardDataProps(result.current); expect({ none: p.noPickups, lines: p.stopRoutes.map(r => r.noNumber?.text.replace(/\u2060/g, '').replace(/\u00a0/g, ' ')) }).toEqual(says); });
  });
  it('legitimate: keeps today\'s words on a file built before the hours', async () => {
    const card = open({ version: 1, edges: {} });
    await waitFor(() => expect(card()).toEqual({ none: false, lines: ['2 trips from 7–8 PM'] }));
  });
});

// Ontario Northland's 12:30 AM bus to Sault Ste Marie leaves on Saturday night, and the saved hours have it on Sunday: 602's as saved on 2026-12-27.
describe('a stop card with a bus on the next morning (CIV-7449)', () => {
  const card = (stopId: string, saved: string[]) => {
    file.now = { version: 1, edges: {}, leaving: { 602: { [stopId]: saved } } };
    const named = { 'ontario-northland': { type: 'FeatureCollection', features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [-89.3, 48.4] }, properties: { stopId, stopName: 'THUNDER BAY', agencySlug: 'ontario-northland', routeIds: ['602'], routePeriodBits: [stopRoutePeriodBit('Saturday', 'late')] } },
    ] } } as unknown as Record<string, GeoJSON.FeatureCollection>;
    return renderHook(() => useStopCardData({ layers: named, selectedStop: `ontario-northland::${stopId}`, currentDay: 'Saturday', period: 'late', agencies, stopAgencyFilter: null })).result;
  };
  it('never says no routes pick up riders at Thunder Bay from 11 PM to 2 AM on a Saturday', async () => {
    const other = card('508', ['', '', '']);
    await waitFor(() => expect(stopCardDataProps(other.current).noPickups).toBe(true));
    const thunderBay = card('507', ['o1', '', 'o?']), asked = file.asked;
    await waitFor(() => expect(asked).toBeGreaterThan(1));
    await new Promise(done => setTimeout(done, 20));
    expect(stopCardDataProps(thunderBay.current).noPickups).toBe(false);
  });
});

// CIV-6092 (Ryan: "u cant click a stop to open it either"): a stop the route's figures don't hold opens Studio's own stop card
// from the agency's map, saying there is no data; one they do hold keeps its figures.
import { render, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AgencySummary } from '../../../../../shared/liveAgency';
import type { LiveV3 } from '../../../../../shared/liveDashboard';
import { STUDIO_NO_DATA } from '../../../../../shared/studioWording';

const NO_ROUTES = new Map();
const point = (stopId: string, stopName: string, lon: number) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, 43.64] }, properties: { stopId, stopName } });
const GEO = { type: 'FeatureCollection', features: [point('s0', 'Queen St West at Dufferin St', -79.43), point('4167', 'King St West at Dufferin St', -79.428)] };
const counts = { n: 100, early: 10, onTime: 80, late: 10, earlyShare: 0.1, onTimeShare: 0.8, lateShare: 0.1, notLateShare: 0.9 };
const block = { overall: counts, byHour: [], byDate: [], byDirection: { '0': counts } };
const adherence = { timepoints: { all: block, weekday: block, saturday: block, sunday: block }, allStops: { all: block, weekday: block, saturday: block, sunday: block } };
const stops = ['Queen St West at Dufferin St', 'Queen St West at Shaw St'].map((name, i) => ({ stopId: `s${i}`, name, directionId: 0, order: i, n: 90, medianMin: 1, p90Min: 6, lateShare: 0.1, earlyShare: 0.1, ranked: true, lonLat: [-79.43 + i / 100, 43.64] }));
const band = { stops, buildup: [], adherence };
const v3 = {
  schema: 3, window: { days: 7, dates: ['2026-12-08', '2026-12-14'], requestedDays: 7 }, thresholds: { earlyAtOrBelowMin: -1.5, lateAtOrAboveMin: 5.5, bunchedGapSec: 120 }, method: '',
  swaps: { reassigned: 0, dropped: 0, rate: 0 }, uncertainty: { nearCutoffShare: 0.1, withinMin: 0.75, note: '' }, totals: { runs: 10, stopPassages: 100, droppedOffTimetable: 0 },
  directionLabels: { '0': 'Westbound' }, adherence, stops, buildup: [], bunching: [], bands: { all: band, amPeak: band, midday: band, pmPeak: band, evening: band },
} as unknown as LiveV3;
const own = { now: { kind: 'loading' } as Record<string, unknown> };
vi.mock('./useNetworkData', () => ({ default: () => ({ network: NO_ROUTES, done: false }) }));
vi.mock('./useTimeLossReports', () => ({ useTimeLossData: () => NO_ROUTES }));
vi.mock('../../../../hooks/useLiveDashboard', () => ({ useLiveDashboard: () => own.now }));
vi.mock('../../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => GEO }));

const { useLiveBody } = await import('./useLiveBody');
const s = { routes: [], held: [], weekly: null, daily: {}, worstStops: [], delayStarts: [], bunchingForms: [] } as unknown as AgencySummary;
const noop = () => {};
const body = (stopId: string) => {
  const pick = { kind: 'stop' as const, stopId };
  return renderHook(() => useLiveBody({ agency: 'ttc', agencyName: 'TTC', s, route: '504', setRoute: noop, dir: null, setDir: noop, band: 'all', measure: null, pick, setPick: noop, inStudio: true }));
};
const text = (card: React.ReactNode) => render(<>{card}</>).container.textContent;
const ready = { kind: 'done', data: { status: 'ready', agency: 'ttc', route: '504', generatedAt: '2026-12-15T20:00:00Z', replacementBuses: false, v3, note: null, uncertainStart: [] } };
beforeEach(() => { own.now = ready; });

it("opens a stop only the map holds, at its place, with its name and no data", () => {
  const { result, rerender } = body('4167');
  expect(text(result.current.card)).toBe(`King St West at Dufferin St${STUDIO_NO_DATA}`);
  expect(result.current.anchor).toEqual([-79.428, 43.64]);
  expect(result.current.model.stops.map(x => x.stopId)).toEqual(['s0', 's1', '4167']);
  const first = result.current;
  rerender();
  expect(result.current.model).toBe(first.model);
  expect(result.current.card).toBe(first.card);
});

it('a stop with figures keeps its own card, and adds no stop to the map', () => {
  const { result } = body('s0');
  expect(text(result.current.card)).toContain('Queen St West at Dufferin St');
  expect(text(result.current.card)).not.toContain(STUDIO_NO_DATA);
  expect(result.current.model.stops).toHaveLength(2);
});

it('says nothing while the figures load, and opens it for a route that has none', () => {
  own.now = { kind: 'loading' };
  expect(body('4167').result.current.card).toBeNull();
  own.now = { kind: 'error' };
  expect(text(body('4167').result.current.card)).toBe(`King St West at Dufferin St${STUDIO_NO_DATA}`);
});

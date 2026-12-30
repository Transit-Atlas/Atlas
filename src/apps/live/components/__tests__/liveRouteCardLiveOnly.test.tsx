import '../../../../test/savedReads';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';

const LAT = 43.65;
const lon = (i: number) => -79.36 - i * 0.01;
const band = { trips: 600, days: 15, firstDate: 'a', lastDate: 'b', actualMedianSec: 120, scheduledMedianSec: 120, gainedMedianSec: 0, gainedP90Sec: 20 };
const seg = (i: number) => ({ fromStopId: `S${i}`, toStopId: `S${i + 1}`, fromName: `King St at Stop ${i}`, toName: `King St at Stop ${i + 1}`, directionId: 0, terminal: i === 0, bands: { all: band }, coordinates: [[lon(i), LAT], [lon(i + 1), LAT]] });
const segmentData = {
  agency: 'ttc', route: '505', generatedAt: '', dates: ['2026-10-08', '2026-10-14'], observations: 0, directionLabels: { 0: 'Westbound', 1: 'Eastbound' },
  segments: [0, 1, 2, 3].map(seg), headways: [], tripDirections: { 0: ['t1', 't2'] },
};
// The analysis file's load: loaded (the default), still loading, or loaded and missing.
const status: { data: typeof segmentData | null; settled: boolean } = { data: segmentData, settled: true };
vi.mock('../../../../hooks/useSegmentDelay', () => ({ useSegmentDelayStatus: () => status }));

import LiveRoutePerformance, { agencyHour, agencyTime } from '../LiveRoutePerformance';
import { liveNotRunningText } from '../../../../../shared/noticeCopy';
import { STUDIO_ROUTE_PANEL_PENDING } from '../../../../../shared/liveWording';
import { localHour, localMinute } from '../../../../../shared/liveAgencyConfig';
import { LIVE_AGENCY_TIMEZONES } from '../../../../../shared/livePollingConfig';
import { clockTime } from '../../../../../shared/timeText';

const car = (id: string, tripId: string, at: number, tsEpoch: number): LiveVehicle => ({
  id, tripId, routeShortName: '505', displayName: '', lat: LAT, lon: lon(at), bearing: null, speedKmh: null, tsEpoch,
  delayMin: null, headsign: null, directionId: null, vehicleLabel: null, status: 'no_data', agencySlug: 'ttc',
});
const card = (vehicles: LiveVehicle[] = []) => render(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={vehicles} feedDegraded={false} />);

// 2026-10-26 13:00 UTC = 9 AM in Toronto.
const T0_MS = Date.UTC(2026, 9, 26, 13, 0, 0);
const T0 = T0_MS / 1000;

describe('route card shows only what is live (CIV-892)', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) }))); });
  afterEach(() => vi.unstubAllGlobals());

  it('has no period pills, archive summary or Details', () => {
    card();
    for (const label of ['All day', 'AM Peak', 'Midday', 'PM Peak', 'Evening']) expect(screen.queryByRole('button', { name: label })).toBeNull();
    expect(screen.queryByText(/Last \d+ days/)).toBeNull();
    expect(screen.queryByRole('link', { name: /Full analysis/ })).toBeNull();
    expect(screen.queryByText(/Details/)).toBeNull();
    expect(screen.queryByText(/Gaps at each stop|Stood still|Time between stops/)).toBeNull();
  });

  it('asks only for the recorded half hour, never the analysis summary (CIV-893, CIV-2047)', async () => {
    card([car('a', 't1', 2, Math.floor(Date.now() / 1000))]);
    await act(async () => {});
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
    expect(urls.some(u => u.includes('/live/recent?agency=ttc&route=505'))).toBe(true);
    expect(urls.some(u => u.includes('dashboard'))).toBe(false);
  });
});

// CIV-6247: TTC 86 said "Not running right now." above its own 5 buses.
describe('a card with a live vehicle never says the route isn\'t running, whatever the timetable reads', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) }))); });
  afterEach(() => { vi.unstubAllGlobals(); status.data = segmentData; });
  const live = [car('a', 't1', 2, Math.floor(Date.now() / 1000))];
  const LINE = liveNotRunningText(null);
  for (const [name, data, feedDegraded, gaps] of [['with gaps', segmentData, false, false], ['on the route card\'s own rows', segmentData, false, true], ['with no analysis', null, false, false], ['with the feed down', segmentData, true, false]] as const) {
    it(name, async () => {
      status.data = data as typeof status.data;
      const props = { slug: 'ttc', routeShortName: '505', feedDegraded, noTripsAt: () => LINE, ...(gaps ? { onDestinationGaps: () => {} } : {}) };
      const view = render(<LiveRoutePerformance {...props} vehicles={[]} />);
      await act(async () => {});
      expect(screen.getByText(LINE)).toBeTruthy(); // with none out, it says so
      view.rerender(<LiveRoutePerformance {...props} vehicles={live} />);
      expect(screen.queryByText(LINE)).toBeNull();
    });
  }
});

describe('"Right now" from the map\'s live positions (CIV-893)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(T0_MS); });
  afterEach(() => vi.useRealTimers());

  it('counts the cars and shows the gap once the car ahead has been seen passing', () => {
    const view = card([car('a', 't1', 1, T0)]);
    vi.setSystemTime(T0_MS + 120_000);
    // Car a moved from stop 1 to stop 2; car b is now where a was a minute ago.
    act(() => { view.rerender(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={[car('a', 't1', 2, T0 + 120), car('b', 't2', 1.5, T0 + 120)]} feedDegraded={false} />); });
    // Ryan, 2026-11-27: no "Right now" heading while the reading is fresh.
    expect(screen.queryByText('Right now')).toBeNull();
    expect(screen.getByText('Vehicles')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    // CIV-3735 (figures from the stop reading): this analysis has no timetable gap at its stops, so no stop is judged and the
    // card shows no Longest or Shortest gap rather than the vehicles' spacing.
    expect(screen.queryByText('Longest gap')).toBeNull();
    expect(screen.queryByText('Shortest gap')).toBeNull();
    // CIV-2901 v3: no direction pills; each direction is headed by its name, as the regular card's directions are.
    expect(screen.queryByRole('button', { name: 'Westbound' })).toBeNull();
    expect(screen.getByText('Westbound')).toBeTruthy();
    expect(screen.queryByText(/Fewer than 2 cars/)).toBeNull();
  });

  it('shows a gap as soon as the card opens, from the recorded half hour (CIV-2047)', async () => {
    // The recording saw car a at stop 1 two minutes ago; now car b is there and car a is at stop 2. CIV-3173 part 2: the
    // recordings are the card's one feed where they answer (the map's polls only stand in without them).
    const recorded = { now: T0, snapshots: [{ capturedAt: T0 - 120, v: [['a', 't1', LAT, lon(1), T0 - 120]] }, { capturedAt: T0 - 60, v: [['a', 't1', LAT, lon(1.5), T0 - 60]] }, { capturedAt: T0, v: [['a', 't1', LAT, lon(2), T0], ['b', 't2', LAT, lon(1), T0]] }] };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => recorded })));
    card([car('a', 't1', 2, T0), car('b', 't2', 1, T0)]);
    await act(async () => {});
    // CIV-3735: the stop reading needs each stop's timetable gap, which this analysis lacks: no stat.
    expect(screen.getByText('Vehicles').nextElementSibling?.textContent).toBe('2');
    expect(screen.queryByText('Longest gap')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('reads gaps from the recordings only, not the map\'s own polls, so the map and Studio agree (CIV-3173 part 2)', async () => {
    // The recordings have only car a; the map's poll also has car b. The card counts what the recordings hold.
    const recorded = { now: T0, snapshots: [{ capturedAt: T0 - 120, v: [['a', 't1', LAT, lon(1), T0 - 120]] }, { capturedAt: T0, v: [['a', 't1', LAT, lon(2), T0]] }] };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => recorded })));
    card([car('a', 't1', 2, T0), car('b', 't2', 1, T0)]);
    await act(async () => {});
    expect(screen.getByText('Vehicles').nextElementSibling?.textContent).toBe('1');
    expect(screen.queryByText('Longest gap')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('names no time while the data is fresh, and "last updated" once the newest report is over 2 minutes old (CIV-1034)', () => {
    const view = card([car('a', 't1', 2, T0)]);
    // Ryan, 2026-11-27: no "Right now" heading while the reading is fresh.
    expect(screen.queryByText('Right now')).toBeNull();
    view.unmount();
    // The newest report is 2½ min old at 9 AM: it was last updated at 8:57 AM.
    card([car('a', 't1', 2, T0 - 150)]);
    expect(screen.getByText('Right now · last updated 8:57 AM')).toBeTruthy();
  });

  it('shows the count with only one car, with no direction pills, and never "Fewer than 2 cars"', () => {
    card([car('a', 't1', 2, T0)]);
    expect(screen.getByText('Vehicles')).toBeTruthy();
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.queryByText('Longest gap')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eastbound' })).toBeNull();
    expect(screen.queryByText(/Fewer than 2 cars/)).toBeNull();
  });

  it('shows how many of the counted cars are on time by the late standard, and leaves it out where none reports lateness (CIV-1025)', () => {
    // TTC streetcars today: no car reports how late it is, so there is no On time figure.
    const none = card([car('a', 't1', 3, T0), car('b', 't2', 1.5, T0)]);
    expect(screen.queryByText('On time')).toBeNull();
    none.unmount();
    // One on time (+2 min), one late (+7 min); car c goes the other way and isn't counted.
    card([{ ...car('a', 't1', 3, T0), delayMin: 2 }, { ...car('b', 't2', 1.5, T0), delayMin: 7 }, { ...car('c', 't9', 2, T0), delayMin: 0 }]);
    const label = screen.getByText('On time');
    expect(label.nextElementSibling?.textContent).toBe('1');
  });

  it('reports Studio\'s picked direction and the cars it counts (#1163)', () => {
    const onCounted = vi.fn();
    const view = render(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={[car('a', 't1', 3, T0), car('b', 't2', 1.5, T0), car('c', 't9', 2, T0)]} feedDegraded={false} onCounted={onCounted} direction={0} />);
    // Car c's trip isn't in this direction's timetable: it isn't counted, so it isn't listed either.
    expect(onCounted).toHaveBeenLastCalledWith({ directionId: 0, label: 'Westbound', ids: ['a', 'b'] });
    view.unmount();
    expect(onCounted).toHaveBeenLastCalledWith(null);
  });

  it('shows no gaps line while no gap is known yet (cars just seen, no track of the car ahead)', () => {
    card([car('a', 't1', 3, T0), car('b', 't2', 1.5, T0)]);
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.queryByText('Longest gap')).toBeNull();
  });

  it('skips a car on a trip the timetable does not list until it has been seen moving', () => {
    card([car('a', 't1', 3, T0), car('b', 't2', 1.5, T0), car('x', '-99', 2.5, T0)]);
    expect(screen.queryByText('Live feed incomplete right now')).toBeNull();
    expect(screen.getByText('2')).toBeTruthy();
  });

  it('hides "Right now" and its pills when the feed is degraded', () => {
    render(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={[car('a', 't1', 2, T0)]} feedDegraded />);
    expect(screen.queryByText(/Right now/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Westbound' })).toBeNull();
  });
});

describe('agency clock (CIV-899 item 13)', () => {
  it('uses the agency\'s own time zone, not Toronto\'s', () => {
    const d = new Date(T0_MS);
    expect(agencyTime('ttc', d)).toBe('9 AM');
    expect(agencyTime('sfmta', d)).toBe('6 AM');
    expect(agencyHour('sfmta', d)).toBe(6);
    expect(agencyHour('halifax', d)).toBe(10);
  });

  it('reads midnight on the agency clock as 12 AM, through the shared localHour', () => {
    const midnight = new Date(Date.UTC(2026, 11, 12, 5, 0, 0));
    expect(localHour(midnight.getTime(), LIVE_AGENCY_TIMEZONES.ttc)).toBe(0);
    expect(agencyTime('ttc', midnight)).toBe('12 AM');
    const afterMidnight = new Date(Date.UTC(2026, 11, 12, 5, 42, 0));
    expect(localHour(afterMidnight.getTime(), LIVE_AGENCY_TIMEZONES.ttc)).toBe(0);
    expect(localMinute(afterMidnight.getTime(), LIVE_AGENCY_TIMEZONES.ttc)).toBe(42);
    expect(agencyTime('ttc', afterMidnight)).toBe('12:42 AM');
  });

  it('with no zone listed for the agency, reads the browser clock through the shared helpers', () => {
    const d = new Date(T0_MS);
    const expected = clockTime(localHour(d.getTime(), undefined) * 60 + localMinute(d.getTime(), undefined));
    expect(agencyTime('no-such-agency', d)).toBe(expected);
  });

  it('keeps no private Intl clock: agencyTime reads through localHour and localMinute', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/apps/live/components/LiveRoutePerformance.tsx', 'utf8');
    expect(src).not.toMatch(/Intl\.DateTimeFormat/);
    expect(src).toMatch(/localHour\(ms, timeZone\)/);
    expect(src).toMatch(/localMinute\(ms, timeZone\)/);
  });
});

describe('a route with no Live analysis (CIV-1413 B)', () => {
  afterEach(() => { status.data = segmentData; status.settled = true; });

  it('says so in one grey line once loading has finished', () => {
    status.data = null; status.settled = true;
    card();
    expect(screen.getByText('Live figures for this route aren’t available yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Right now/)).toBeNull();
  });

  it('says only the right-now reading is missing in Studio (CIV-2021)', () => {
    status.data = null; status.settled = true;
    render(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={[]} feedDegraded={false} unavailableMessage={STUDIO_ROUTE_PANEL_PENDING.noReading} />);
    expect(screen.getByText(STUDIO_ROUTE_PANEL_PENDING.noReading)).toBeInTheDocument();
    expect(screen.queryByText('Live figures for this route aren’t available yet.')).toBeNull();
  });

  it('says nothing about live figures while the route has live vehicles (#1796: Burlington 1 listed live buses below it)', () => {
    status.data = null; status.settled = true;
    const view = card([car('a', 't1', 2, Math.floor(Date.now() / 1000))]);
    expect(screen.queryByText('Live figures for this route aren’t available yet.')).toBeNull();
    expect(view.container.textContent).toBe('');
  });

  it('shows nothing while the file is still loading', () => {
    status.data = null; status.settled = false;
    const view = card();
    expect(view.container.textContent).toBe('');
  });
});

describe('#1877: on main Live\'s route card, "Right now" repeats no destination', () => {
  it('draws nothing and hands the gaps to the card\'s rows', () => {
    const onDestinationGaps = vi.fn();
    const { container } = render(<LiveRoutePerformance slug="ttc" routeShortName="505" vehicles={[car('a', 't1', 3, T0), car('b', 't2', 1.5, T0)]} feedDegraded={false} onDestinationGaps={onDestinationGaps} scheduledRowsFor={() => null} />);
    expect(container.textContent).toBe('');
    expect(screen.queryByText(/Right now/)).toBeNull();
    expect(onDestinationGaps).toHaveBeenCalled();
  });
});

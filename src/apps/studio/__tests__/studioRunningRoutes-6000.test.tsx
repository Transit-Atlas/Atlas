// CIV-6000 (Ryan: "i literally asked for these both to be brought up to parity"): Studio's Live lists every route running now with main
// Live's own list, under the agency's weekly figures.
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { LiveVehicle } from '../../../context/LiveVehiclesMapOverlay';

vi.mock('../../../hooks/useAgencyGeo', () => ({ useAgencyGeo: () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: null, properties: { routeShortName: 'blue', routeLongName: 'Viva Blue' } }] }) }));
const view = vi.hoisted(() => ({ bounds: null as null | { s: number; n: number; w: number; e: number } }));
vi.mock('../../../context/ViewportContext', () => ({ useViewport: () => view }));
vi.mock('../../../hooks/useAgencies', () => ({ useAgencies: () => ({ agencies: [] }) }));

import { LIVE_NOTHING_ACTIVE, loadingText } from '../../../../shared/noticeCopy';
import Routes, { useStudioRunning } from '../StudioRunningRoutes';

function StudioRunningRoutes({ slug, vehicles, ...rest }: { slug: string; vehicles: LiveVehicle[] } & Omit<Parameters<typeof Routes>[0], 'running'>) {
  return <Routes running={useStudioRunning(slug, vehicles)} {...rest} />;
}

const v = (id: string, routeShortName: string, status = 'on_time') => ({ id, routeShortName, agencySlug: 'yrt', status }) as unknown as LiveVehicle;

describe("Studio's Live lists every route running now (CIV-6000)", () => {
  it('each route once, with its vehicles and how many are late, and a click opens it', () => {
    const onPick = vi.fn();
    render(<StudioRunningRoutes slug="yrt" vehicles={[v('a', 'blue'), v('b', 'blue', 'late'), v('c', '99')]} onPick={onPick} />);
    const rows = screen.getAllByRole('button');
    expect(rows).toHaveLength(2);
    const blue = rows.find(r => /Viva Blue/i.test(r.textContent ?? ''))!;
    expect(blue.textContent).toContain('2 vehicles');
    expect(blue.textContent).toContain('1 late');
    fireEvent.click(blue);
    expect(onPick).toHaveBeenCalledWith('blue');
  });
  it('nothing with no vehicle out', () => {
    const { container } = render(<StudioRunningRoutes slug="yrt" vehicles={[]} onPick={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
  it("the agency card's mode pill narrows it, and says so when none of those routes is out (CIV-5554)", () => {
    const { rerender } = render(<StudioRunningRoutes slug="yrt" vehicles={[v('a', 'blue'), v('c', '99')]} only={new Set(['99'])} none="none out" onPick={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    rerender(<StudioRunningRoutes slug="yrt" vehicles={[v('a', 'blue')]} only={new Set(['99'])} none="none out" onPick={() => {}} />);
    expect(screen.getByText('none out')).toBeTruthy();
  });
  it('only routes with a vehicle on screen, by main Live\'s own rule; with none, all of them under "Outside this view" (CIV-6048)', () => {
    const at = (id: string, r: string, lat: number) => ({ ...v(id, r), lat, lon: 0 }) as LiveVehicle;
    const list = [at('a', 'blue', 1), at('c', '99', 9)];
    view.bounds = { s: 0, n: 2, w: -1, e: 1 };
    const { rerender } = render(<StudioRunningRoutes slug="yrt" vehicles={list} onPick={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    view.bounds = { s: 20, n: 22, w: -1, e: 1 };
    rerender(<StudioRunningRoutes slug="yrt" vehicles={[...list]} onPick={() => {}} />);
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText(/Outside this view · 2 vehicles/)).toBeTruthy();
    view.bounds = null;
  });
  it("no vehicle to list: the Live heading and dot stay, with main Live's own words for a feed still loading or with none out; a failed feed's words are the map's pill (CIV-6392)", () => {
    const none = { slug: 'yrt', vehicles: [], dot: <i data-testid="dot" />, onPick: () => {} };
    const { rerender } = render(<StudioRunningRoutes {...none} feed={{ answered: false, feedError: null }} />);
    const heading = () => { expect(screen.getByText('Live')).toBeTruthy(); expect(screen.getByTestId('dot')).toBeTruthy(); };
    heading();
    expect(screen.getByText(loadingText('live vehicles'))).toBeTruthy();
    rerender(<StudioRunningRoutes {...none} feed={{ answered: true, feedError: 'timeout' }} />);
    heading();
    expect(screen.queryByText(loadingText('live vehicles'))).toBeNull();
    expect(screen.queryByText(LIVE_NOTHING_ACTIVE)).toBeNull();
    rerender(<StudioRunningRoutes {...none} feed={{ answered: true, feedError: null }} />);
    heading();
    expect(screen.getByText(LIVE_NOTHING_ACTIVE)).toBeTruthy();
    const read = (f: string) => readFileSync(join(import.meta.dirname, '../..', f), 'utf8');
    expect(read('studio/Live.tsx')).toContain('<StudioRunningRoutes running={listed} feed={live}');
    for (const f of ['live/LiveVehicles.tsx', 'studio/StudioRunningRoutes.tsx', 'studio/StudioSearch.tsx']) expect(read(f), f).toContain('<LiveListLoading />');
  });
  it("is main Live's list, on the page with weekly figures", () => {
    const read = (p: string) => readFileSync(join(import.meta.dirname, '../..', p), 'utf8');
    for (const f of ['live/LiveVehicles.tsx', 'studio/StudioRunningRoutes.tsx']) expect(read(f), f).toContain('<RouteGroupList');
    expect(read('studio/Live.tsx')).toContain('<StudioRunningRoutes');
  });
});

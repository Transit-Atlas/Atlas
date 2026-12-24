// CIV-6089 (owner: "should the route list say at a glance the live frequency too", picked: "7 Bathurst · 5–8 min
// apart" instead of the count, with the card's colour dot): the shared Live route row shows its slower direction's
// live spacing in place of its vehicle count; a route with no reading keeps its count. The count stays on its card.
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { headwayToTierColor } from '../../../../../shared/colors';
import { buildRouteKey } from '../../../../../shared/routeKey';
import { liveDotMinutes } from '../../../../utils/liveRowValue';
import type { LiveVehicle } from '../../../../context/LiveVehiclesMapOverlay';
import { RouteGroupList } from '../RouteGroupList';
import type { RouteGroup } from '../types';
import type { LiveRowGap } from '../../../../../shared/liveWording';

const group = (routeShortName: string, vehicles: number, lateCount = 0): RouteGroup => ({
  agencySlug: 'ttc', routeShortName, displayName: 'Bathurst',
  vehicles: Array.from({ length: vehicles }, (_, i) => ({ id: `${routeShortName}-${i}` })) as unknown as LiveVehicle[],
  lateCount, earlyCount: 0, dominantStatus: lateCount > 0 ? 'late' : 'on_time',
});

const GAP: LiveRowGap = { from: 5, longest: 8, median: 6 };

const list = (gaps?: ReadonlyMap<string, LiveRowGap>) => render(
  <RouteGroupList groups={[group('7', 14, 1), group('36', 3)]} selectedRoute={null} colorMode="default"
    multipleAgencies={false} agencies={[]} gaps={gaps} onRouteClick={vi.fn()} />,
);

describe("Live's route list shows how far apart vehicles are (CIV-6089)", () => {
  it("reads the spacing with the card row's dot instead of the count, and keeps how many are late", () => {
    const { container } = list(new Map([[buildRouteKey('ttc', '7'), GAP]]));
    const text = container.textContent ?? '';
    expect(text).toContain('7Bathurst');
    expect(text).toContain('5–8 min apart');
    expect(text).not.toContain('14 vehicles');
    expect(text).toContain('1 late');
    // The dot is coloured by the typical (median) gap, on the map's tiers, as the card row's dot is.
    const dot = container.querySelector('.rounded-full')!;
    const ref = document.createElement('span');
    ref.style.background = headwayToTierColor(liveDotMinutes(GAP), 'default');
    expect((dot as HTMLElement).style.background).toBe(ref.style.background);
    expect(dot.parentElement?.textContent).toContain('5–8 min apart');
  });

  it('a route with no reading shows its vehicle count as before, with no dot', () => {
    const { container } = list(new Map([[buildRouteKey('ttc', '7'), GAP]]));
    const rows = [...container.querySelectorAll('button')];
    const noReading = rows.find(r => (r.textContent ?? '').includes('36'))!;
    expect(noReading.textContent).toContain('3 vehicles');
    expect(noReading.querySelector('.rounded-full')).toBeNull();
  });

  it('no gaps at all: every row shows its count, as today', () => {
    const { container } = list();
    const text = container.textContent ?? '';
    expect(text).toContain('14 vehicles');
    expect(text).toContain('1 late');
    expect(text).not.toContain('min apart');
    expect(container.querySelector('.rounded-full')).toBeNull();
  });

  it('a long name wraps beside the figure, never cut off, as in every route list', () => {
    const { container } = list(new Map([[buildRouteKey('ttc', '7'), GAP]]));
    const name = [...container.querySelectorAll('p')].find(p => (p.textContent ?? '').includes('Bathurst'))!;
    expect(name.className).toContain('line-clamp-2');
    expect(name.className).not.toContain('truncate');
    expect(name.getAttribute('title')).toBe('7 Bathurst');
  });
});

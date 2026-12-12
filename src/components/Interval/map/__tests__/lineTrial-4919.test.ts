// CIV-4919: Ryan's three line options on the real map ("i would need to see this live i think"): dev builds only, by
// ?lineWidth=1|2|3, through the shared width and opacity stops every route layer reads; today's lines without it.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lineTrialFrom } from '../../../../../shared/lineTrial';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function stopsFor(search: string) {
  vi.stubGlobal('location', { search });
  vi.resetModules();
  const { ROUTE_LINE_WIDTH_STOPS, LOCAL_ROUTE_LINE_OPACITY, fadedRouteWidthAt } = await import('../routeStyle');
  const { ROUTE_LINE_OPACITY_STOPS } = await import('../../../../../shared/colors');
  return { widths: [...ROUTE_LINE_WIDTH_STOPS], opacities: [...ROUTE_LINE_OPACITY_STOPS.map(([, o]) => o), LOCAL_ROUTE_LINE_OPACITY], faded11: fadedRouteWidthAt(11) };
}

describe('dev-only line trial (CIV-4919)', () => {
  it('reads the option only in dev builds, and only 1, 2 or 3', () => {
    expect(lineTrialFrom('?lineWidth=2', 'dev')).toBe(2);
    for (const mode of ['public', 'preview', 'beta'] as const) expect(lineTrialFrom('?lineWidth=2', mode)).toBe(0);
    expect(lineTrialFrom('?lineWidth=4', 'dev')).toBe(0);
    expect(lineTrialFrom('', 'dev')).toBe(0);
    expect(lineTrialFrom(undefined, 'dev')).toBe(0);
  });

  it('draws today\'s lines without the param, and each option through the shared stops', async () => {
    const today = await stopsFor('');
    expect(today.widths).toEqual([8, 1.8, 11, 2, 14, 2.5, 17, 3.5]);
    expect(today.opacities).toEqual([0.7, 0.8, 0.9, 0.9]);

    const one = await stopsFor('?lineWidth=1');
    expect(one.widths).toEqual([8, 2.8, 11, 3, 14, 3.5, 17, 4.5]);
    expect(one.opacities).toEqual(today.opacities);

    const two = await stopsFor('?lineWidth=2');
    expect(two.widths).toEqual(one.widths);
    expect(two.opacities).toEqual([1, 1, 1, 1]);

    const three = await stopsFor('?lineWidth=3');
    expect(three.widths).toEqual(today.widths);
    expect(three.opacities).toEqual([1, 1, 1, 1]);
    // Lines faded behind a selection keep today's width under every option.
    for (const o of [one, two, three]) expect(o.faded11).toBeCloseTo(today.faded11);
  });
});

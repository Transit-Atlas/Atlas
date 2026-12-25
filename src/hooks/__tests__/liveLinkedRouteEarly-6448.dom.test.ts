import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLiveRouteRequest } from '../useLiveView';

// CIV-6448: a Live link's own route opened only once the main map handed it over, which waits for the map's copy of the
// agency's routes (a deferred batch): a linked TTC 504 opened about 10 s after its vehicles were in. Live now opens its
// link's route as soon as the agency is in view, and the map's later hand-over of the same route is not a second request.
const setUrl = (search: string) => window.history.replaceState(null, '', `/apps/live${search}`);

function run(props: { active?: boolean; visibleSlugs: string[]; routeRequest?: { slug: string; routeShortName: string; ts: number } | null }) {
  const open = vi.fn();
  const flyTo = vi.fn();
  const pendingRouteRef = { current: null as string | null };
  const hook = renderHook((p: typeof props) => useLiveRouteRequest({
    active: p.active ?? true, routeRequest: p.routeRequest ?? null, visibleSlugs: p.visibleSlugs, pendingRouteRef, open, flyTo,
  }), { initialProps: props });
  return { open, flyTo, hook };
}

describe('Live opens its link\'s route without waiting for the map (CIV-6448)', () => {
  afterEach(() => setUrl(''));

  it('opens the linked route as soon as its agency is in view', () => {
    setUrl('?route=ttc%3A%3A504');
    const { open } = run({ visibleSlugs: ['ttc', 'miway'] });
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('ttc::504');
  });

  it('waits for the agency to come into view, then opens it', () => {
    setUrl('?route=ttc%3A%3A504');
    const { open, hook } = run({ visibleSlugs: [] });
    expect(open).not.toHaveBeenCalled();
    hook.rerender({ visibleSlugs: ['ttc'] });
    expect(open).toHaveBeenCalledWith('ttc::504');
  });

  it('the map handing over the same route later is not a second request', () => {
    setUrl('?route=ttc%3A%3A504');
    const { open, flyTo, hook } = run({ visibleSlugs: ['ttc'] });
    hook.rerender({ visibleSlugs: ['ttc'], routeRequest: { slug: 'ttc', routeShortName: '504', ts: 1 } });
    expect(open).toHaveBeenCalledTimes(1);
    expect(flyTo).not.toHaveBeenCalled();
    // A later, different route handed over still opens.
    hook.rerender({ visibleSlugs: ['ttc'], routeRequest: { slug: 'ttc', routeShortName: '501', ts: 2 } });
    expect(open).toHaveBeenLastCalledWith('ttc::501');
  });

  it('does nothing from the address while Live is not the open page', () => {
    setUrl('?route=ttc%3A%3A504');
    const { open } = run({ active: false, visibleSlugs: ['ttc'] });
    expect(open).not.toHaveBeenCalled();
  });
});

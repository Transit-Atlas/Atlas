import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { ROUTE_ON_SCREEN_MIN_PX, cardInFramingPlace, ensureRouteOnScreen, frameRoute, isRouteOnScreen, paddedCenter, routeFitStep, routeFramePadding, sameRouteKey, selectionFramePadding } from '../routeFraming';
import { routeKeyForShortName } from '../../../../../shared/routeKey';

function fakeMap(width = 1200, height = 800, zoom = 10) {
  return {
    getContainer: () => ({ clientWidth: width, clientHeight: height }),
    getZoom: () => zoom,
    fitBounds: vi.fn(),
    flyTo: vi.fn(),
  } as unknown as maplibregl.Map & { fitBounds: ReturnType<typeof vi.fn>; flyTo: ReturnType<typeof vi.fn> };
}

describe('routeFramePadding', () => {
  it('leaves room for the card on the left or right on wide screens', () => {
    expect(routeFramePadding(fakeMap())).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
    expect(routeFramePadding(fakeMap(), 'right')).toEqual({ top: 80, bottom: 80, left: 80, right: 280 });
  });

  it('uses the bottom-sheet padding on phones only when asked', () => {
    expect(routeFramePadding(fakeMap(390, 800), 'left', { phoneSheet: true })).toEqual({ top: 75, bottom: 360, left: 45, right: 45 });
    expect(routeFramePadding(fakeMap(390, 800))).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
    expect(routeFramePadding(fakeMap(1200, 800), 'left', { phoneSheet: true })).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
  });
});

describe('frameRoute', () => {
  it('does nothing without points', () => {
    const map = fakeMap();
    expect(frameRoute(map, 'user-pick', [])).toBe(false);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('fits the bounds with the default padding and max zoom', () => {
    const map = fakeMap();
    expect(frameRoute(map, 'user-pick', [[-79.5, 43.6], [-79.3, 43.7], [-79.4, 43.65]])).toBe(true);
    expect(map.fitBounds).toHaveBeenCalledWith([[-79.5, 43.6], [-79.3, 43.7]], { padding: { top: 80, bottom: 80, left: 320, right: 80 }, maxZoom: 14 });
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('honours the side, max zoom and phone sheet options', () => {
    const map = fakeMap(390, 800);
    frameRoute(map, 'user-pick', [[0, 0], [1, 1]], { side: 'right', maxZoom: 16, phoneSheet: true });
    expect(map.fitBounds).toHaveBeenCalledWith([[0, 0], [1, 1]], { padding: { top: 75, bottom: 360, left: 45, right: 45 }, maxZoom: 16 });
  });

  it('flies to a single point without zooming out', () => {
    const map = fakeMap(1200, 800, 15);
    frameRoute(map, 'user-pick', [[-79.4, 43.65], [-79.4, 43.65]]);
    const padding = { top: 80, bottom: 80, left: 320, right: 80 };
    expect(map.flyTo).toHaveBeenCalledWith({ center: paddedCenter([-79.4, 43.65], 15, padding), zoom: 15, duration: 900 });
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('takes custom padding, duration and max zoom (Live analysis map)', () => {
    const map = fakeMap();
    const padding = { top: 72, bottom: 72, left: 72, right: 72 };
    frameRoute(map, 'user-pick', [[0, 0], [1, 1]], { padding, maxZoom: 15, duration: 0 });
    expect(map.fitBounds).toHaveBeenCalledWith([[0, 0], [1, 1]], { padding, maxZoom: 15, duration: 0 });
    frameRoute(map, 'user-pick', [[2, 2]], { padding, maxZoom: 15, duration: 0 });
    expect(map.flyTo).toHaveBeenCalledWith({ center: paddedCenter([2, 2], 15, padding), zoom: 15, duration: 0 });
  });

  // The camera keeps a flyTo's padding, and the next route fit adds its own on top: a route picked after a vehicle
  // fit into the map less the card's width twice and zoomed out to the region (CIV-1088).
  it('never hands its padding to the camera when it flies to a point', () => {
    const map = fakeMap(1000, 680, 12);
    frameRoute(map, 'user-pick', [[-79.4, 43.65]], { maxZoom: 15, padding: { top: 80, bottom: 80, left: 409, right: 80 } });
    expect(map.flyTo.mock.calls[0][0]).not.toHaveProperty('padding');
    const [lon] = map.flyTo.mock.calls[0][0].center;
    expect(lon).toBeLessThan(-79.4);
  });
});

describe('selectionFramePadding (main map route selection)', () => {
  // Room MapLibre's fitBounds has left to fit the route into (it subtracts the padding from the canvas).
  const fitArea = (map: maplibregl.Map, p: maplibregl.PaddingOptions) => {
    const { clientWidth, clientHeight } = map.getContainer();
    return { width: clientWidth - (p.left ?? 0) - (p.right ?? 0), height: clientHeight - (p.top ?? 0) - (p.bottom ?? 0) };
  };

  it('frames above the phone bottom sheet instead of squeezing the route into a sliver (iPhone 402x874)', () => {
    const phone = fakeMap(402, 874);
    // The side-card padding left a 2px-wide column, so selecting TTC 80 zoomed out to the Great Lakes.
    expect(fitArea(phone, selectionFramePadding(phone, false)).width).toBe(2);
    const padding = selectionFramePadding(phone, true);
    expect(padding).toEqual({ top: 75, bottom: 393, left: 45, right: 45 });
    const area = fitArea(phone, padding);
    expect(area.width).toBeGreaterThan(300);
    expect(area.height).toBeGreaterThan(400);
  });

  it('keeps the side-card padding on wide screens even with the sheet feature on', () => {
    expect(selectionFramePadding(fakeMap(1200, 800), true)).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
    expect(selectionFramePadding(fakeMap(1200, 800), false)).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
  });

  it('keeps a long line clear of the route card where it really ends on wide screens (#1516)', () => {
    // The card at 1300x810 runs from x=133 to x=413: the fixed 320px left a line's end under it (CTA Green's Harlem end).
    const card = { getBoundingClientRect: () => ({ top: 56, bottom: 361, left: 133, right: 413 }) } as Element;
    expect(selectionFramePadding(fakeMap(1300, 810), false, card)).toEqual({ top: 80, bottom: 80, left: 437, right: 80 });
    expect(selectionFramePadding(fakeMap(1300, 810), true, card)).toEqual({ top: 80, bottom: 80, left: 437, right: 80 });
    // A narrower card never gives the line less room than the side-card padding.
    const small = { getBoundingClientRect: () => ({ top: 56, bottom: 361, left: 24, right: 200 }) } as Element;
    expect(selectionFramePadding(fakeMap(1300, 810), false, small).left).toBe(320);
    // No card in the page yet: the side-card padding.
    expect(selectionFramePadding(fakeMap(1300, 810), false, null)).toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
  });

  it('leaves the phone framing unchanged when a card is passed', () => {
    const sheet = { getBoundingClientRect: () => ({ top: 500, bottom: 874, left: 0, right: 402 }) } as Element;
    expect(selectionFramePadding(fakeMap(402, 874), true, sheet)).toEqual(selectionFramePadding(fakeMap(402, 874), true));
  });
});

describe('routeFramePadding measured from the card (Live)', () => {
  const rect = (top: number, bottom: number, left: number, right: number) => ({ top, bottom, left, right });

  it('frames below a phone card that sits at the top (the 506 cars were under it)', () => {
    // Live's card on a 390x844 phone: 68px down to 382px, full width.
    expect(routeFramePadding(fakeMap(390, 844), 'left', { phoneSheet: true, card: rect(68, 382, 21, 357) }))
      .toEqual({ top: 406, bottom: 24, left: 45, right: 45 });
  });

  it('frames above a phone card that is a bottom sheet', () => {
    expect(routeFramePadding(fakeMap(390, 844), 'left', { card: rect(500, 844, 0, 390) }))
      .toEqual({ top: 75, bottom: 368, left: 45, right: 45 });
  });

  it('always leaves some map when the card fills nearly the whole phone screen', () => {
    const p = routeFramePadding(fakeMap(390, 844), 'left', { card: rect(68, 800, 21, 357) });
    expect(844 - (p.top ?? 0) - (p.bottom ?? 0)).toBeGreaterThanOrEqual(120);
  });

  it('clears the card\'s right edge on wide screens, never less than the regular padding', () => {
    expect(routeFramePadding(fakeMap(1280, 800), 'left', { card: rect(68, 382, 133, 413) }))
      .toEqual({ top: 80, bottom: 80, left: 437, right: 80 });
    expect(routeFramePadding(fakeMap(1280, 800), 'left', { card: rect(68, 382, 20, 200) }))
      .toEqual({ top: 80, bottom: 80, left: 320, right: 80 });
  });

  it('falls back to the regular padding with no card', () => {
    expect(routeFramePadding(fakeMap(390, 844), 'left', { phoneSheet: true, card: null })).toEqual(routeFramePadding(fakeMap(390, 844), 'left', { phoneSheet: true }));
  });
});

describe('frameRoute with a minimum zoom (Live place list)', () => {
  it('lands at least at the minimum zoom, centred for the padding', () => {
    const map = fakeMap() as ReturnType<typeof fakeMap> & { cameraForBounds: ReturnType<typeof vi.fn> };
    map.cameraForBounds = vi.fn(() => ({ center: [-79.4, 43.7] as [number, number], zoom: 8.1 }));
    const padding = { top: 10, bottom: 10, left: 10, right: 10 };
    expect(frameRoute(map, 'user-pick', [[-79.6, 43.5], [-79.2, 43.9]], { minZoom: 9.2, padding })).toBe(true);
    expect(map.cameraForBounds).toHaveBeenCalledWith([[-79.6, 43.5], [-79.2, 43.9]], { padding, maxZoom: 14 });
    // The place's middle sits in the middle of the padded area (equal padding: the plain middle).
    const [{ center, zoom }] = map.flyTo.mock.calls[0] as [{ center: [number, number]; zoom: number }];
    expect(zoom).toBe(9.2);
    expect(center[0]).toBeCloseTo(-79.4, 6);
    expect(center[1]).toBeCloseTo(43.7, 6);
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
});

describe('paddedCenter', () => {
  it('moves the centre so the point sits in the middle of the padded area', () => {
    expect(paddedCenter([-79.4, 43.7], 10, { top: 0, bottom: 0, left: 0, right: 0 })[0]).toBeCloseTo(-79.4, 9);
    // A card on top (big top padding): the centre moves north of the point, so the point shows lower down.
    const [lon, lat] = paddedCenter([-79.4, 43.7], 10, { top: 400, bottom: 24, left: 45, right: 45 });
    expect(lon).toBeCloseTo(-79.4, 9);
    expect(lat).toBeGreaterThan(43.7);
  });
});

describe('routeFitStep', () => {
  it('fits a newly picked route when no vehicle card is open', () => {
    expect(routeFitStep('ttc::504|card', null, false)).toBe('fit');
    expect(routeFitStep('ttc::504|card', 'ttc::504|map', false)).toBe('fit');
  });

  it('lets the vehicle frame win when the same click picks the route and opens a vehicle card', () => {
    expect(routeFitStep('ttc::504|card', null, true)).toBe('hold');
  });

  it('holds a later refit (padding change, late route layer) while the vehicle card is open', () => {
    expect(routeFitStep('ttc::504|card', 'ttc::504|map', true)).toBe('hold');
  });

  it('skips a fit that already ran, card or not', () => {
    expect(routeFitStep('ttc::504|card', 'ttc::504|card', false)).toBe('skip');
    expect(routeFitStep('ttc::504|card', 'ttc::504|card', true)).toBe('skip');
  });
});

describe('isRouteOnScreen (CIV-6108)', () => {
  // Screen x is lon*100, y is -lat*100 on a 1200x800 map. The card covers x 120..320 from y 50 down past the bottom.
  const card = { top: 50, bottom: 820, left: 120, right: 320 };
  function screenMap(zoom = 10) {
    const base = fakeMap(1200, 800, zoom) as unknown as { project: (p: [number, number]) => { x: number; y: number } };
    base.project = ([lon, lat]) => ({ x: lon * 100, y: -lat * 100 });
    return base as unknown as maplibregl.Map & { fitBounds: ReturnType<typeof vi.fn>; flyTo: ReturnType<typeof vi.fn> };
  }
  const lonForInsidePx = (px: number) => (320 + px) / 100;

  it('is on screen when a noticeable part of the line is in the uncovered part', () => {
    expect(isRouteOnScreen(screenMap(), [[[5, -4], [8, -4]]], card)).toBe(true);
  });

  it('is not on screen when only the part behind a panel shows', () => {
    expect(isRouteOnScreen(screenMap(), [[[1.2, -4], [3, -4]]], card)).toBe(false);
  });

  it('does not count a speck at the very edge, and counts the least noticeable length', () => {
    expect(isRouteOnScreen(screenMap(), [[[3, -4], [lonForInsidePx(ROUTE_ON_SCREEN_MIN_PX / 4), -4]]], card)).toBe(false);
    expect(isRouteOnScreen(screenMap(), [[[3, -4], [lonForInsidePx(ROUTE_ON_SCREEN_MIN_PX + 1), -4]]], card)).toBe(true);
  });

  it('counts pieces across the route together, and a stretch passing through with both ends outside', () => {
    const pieces = [[[3, -2], [3.45, -2]], [[3, -5], [3.45, -5]]] as const;
    expect(isRouteOnScreen(screenMap(), [pieces[0]] as unknown as [number, number][][], card)).toBe(false);
    expect(isRouteOnScreen(screenMap(), pieces as unknown as [number, number][][], card)).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[5, 1], [5, -9]]], card)).toBe(true);
  });

  it('judges a route with no line by its points, and no lines is never on screen', () => {
    expect(isRouteOnScreen(screenMap(), [[[5, -4]]], card)).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[2, -4]]], card)).toBe(false);
    expect(isRouteOnScreen(screenMap(), [], card)).toBe(false);
    expect(isRouteOnScreen(screenMap(), [[]], card)).toBe(false);
  });

  it('a lone stop inside does not count for a route with a line: only the line px counts', () => {
    const speck = [[[3, -4], [lonForInsidePx(10), -4]], [[5, -4]]] as unknown as [number, number][][];
    expect(isRouteOnScreen(screenMap(), speck, card)).toBe(false);
    const seen = [[[3, -4], [8, -4]], [[1, -4]]] as unknown as [number, number][][];
    expect(isRouteOnScreen(screenMap(), seen, card)).toBe(true);
  });

  it('a route in plain view beside the card, at the map\'s edge or under a short card is on screen (the TTC\'s 7)', () => {
    // 13 px right of the card, inside the 24 px a framed route is kept clear by: this moved the map.
    expect(isRouteOnScreen(screenMap(), [[[3.33, 3], [3.33, -1.9]]], card)).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[4, -0.4], [9, -0.4]]], card)).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[11.6, -2], [11.6, -5]]], card)).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[1.5, -5], [2.8, -5]]], { ...card, bottom: 300 })).toBe(true);
    expect(isRouteOnScreen(screenMap(), [[[13, -2], [13, -5]]], card)).toBe(false);
    expect(isRouteOnScreen(screenMap(), [[[2, -4], [3, -4]]])).toBe(true);
  });
});

describe('ensureRouteOnScreen (CIV-6108)', () => {
  const padding = { top: 80, bottom: 80, left: 320, right: 80 };
  function screenMap(zoom = 10) {
    const base = fakeMap(1200, 800, zoom) as unknown as { project: (p: [number, number]) => { x: number; y: number } };
    base.project = ([lon, lat]) => ({ x: lon * 100, y: -lat * 100 });
    return base as unknown as maplibregl.Map & { fitBounds: ReturnType<typeof vi.fn>; flyTo: ReturnType<typeof vi.fn> };
  }

  it('leaves the map where it is when the route is already on screen', () => {
    const map = screenMap(9);
    expect(ensureRouteOnScreen(map, 'user-pick', [[[5, -4], [8, -5]]], { maxZoom: 15, padding, duration: 0 })).toBe(false);
    // Beside the card but inside the framing's clear space: still on screen, so the map stays.
    expect(ensureRouteOnScreen(map, 'user-pick', [[[3.05, 3], [3.05, -5]]], { maxZoom: 15, padding, card: { top: 50, bottom: 600, left: 120, right: 296 }, duration: 0 })).toBe(false);
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('frames an off-screen route with the shared padding, never closer than the current zoom', () => {
    const map = screenMap(9);
    expect(ensureRouteOnScreen(map, 'user-pick', [[[20, -4], [24, -6]]], { maxZoom: 15, padding, duration: 0 })).toBe(true);
    expect(map.fitBounds).toHaveBeenCalledWith([[20, -6], [24, -4]], { padding, maxZoom: 9, duration: 0 });
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('pans a single off-screen point at the current zoom instead of flying in', () => {
    const map = screenMap(9);
    expect(ensureRouteOnScreen(map, 'user-pick', [[[20, -4]]], { maxZoom: 15, padding, duration: 0 })).toBe(true);
    expect(map.flyTo).toHaveBeenCalledWith({ center: paddedCenter([20, -4], 9, padding), zoom: 9, duration: 0 });
    expect(map.flyTo.mock.calls[0][0]).not.toHaveProperty('padding');
  });
});

describe('sameRouteKey (CIV-6108 positioned link)', () => {
  it('matches the same route across key forms, ignoring branch', () => {
    expect(sameRouteKey('ttc::504', 'ttc::504::branch:504A')).toBe(true);
    expect(sameRouteKey('ttc::504::branch:504A', 'ttc::504')).toBe(true);
  });

  it('does not match another route or another agency', () => {
    expect(sameRouteKey('ttc::504', 'ttc::505')).toBe(false);
    expect(sameRouteKey('ttc::504', 'yrt::504')).toBe(false);
    expect(sameRouteKey('', '')).toBe(false);
  });

  it('a Live link short name and the map route_id meet only through the agency features (burlington::1 is 391)', () => {
    const f = (routeId: string, routeShortName: string) => ({ type: 'Feature', geometry: null, properties: { routeId, routeShortName } }) as unknown as GeoJSON.Feature;
    const features = [f('391', '1'), f('392', '2')];
    // The raw forms never matched, which moved a positioned Burlington link off its shared position.
    expect(sameRouteKey('burlington::391', 'burlington::1')).toBe(false);
    const normalized = routeKeyForShortName('burlington', features, '1');
    expect(normalized).toBe('burlington::391');
    expect(sameRouteKey(normalized ?? '', 'burlington::391')).toBe(true);
    expect(sameRouteKey(routeKeyForShortName('burlington', features, '2') ?? '', 'burlington::391')).toBe(false);
  });

  it('the framing hook recognises a hand-off arrival against the route the link opened with', () => {
    const hook = readFileSync(join(import.meta.dirname, '../useSelectionFraming.ts'), 'utf8');
    expect(hook).toContain('mountLinkRouteRef');
    expect(hook).toMatch(/sameRouteKey\(linkRouteKey, mountRoute\)/);
    expect(hook).toMatch(/sameRouteKey\(linkRouteKey, selectedRoute\)/);
  });

  it('the framing hook normalizes the mount key through the agency features before comparing it', () => {
    const hook = readFileSync(join(import.meta.dirname, '../useSelectionFraming.ts'), 'utf8');
    expect(hook).toMatch(/routeKeyForShortName\(routeSlug, fc\.features, mountParts\.routeId\)/);
    expect(hook).toMatch(/sameRouteKey\(normalizedMount, selectedRoute\)/);
  });
});

describe('cardInFramingPlace (CIV-1093)', () => {
  const card = (top: number) => ({ getBoundingClientRect: () => ({ top }) }) as unknown as Element;

  it('waits on a phone until the card is the bottom sheet, not the list at the top', () => {
    // Entering Live with 504 open: the list sits at the top for a moment, then the sheet opens at 490 of 844.
    expect(cardInFramingPlace(fakeMap(390, 844), card(70))).toBe(false);
    expect(cardInFramingPlace(fakeMap(390, 844), card(490))).toBe(true);
    expect(cardInFramingPlace(fakeMap(390, 844), null)).toBe(false);
  });

  it('never waits on wide screens, where the card sits beside the map', () => {
    expect(cardInFramingPlace(fakeMap(1280, 800), card(70))).toBe(true);
    expect(cardInFramingPlace(fakeMap(1280, 800), null)).toBe(true);
  });
});

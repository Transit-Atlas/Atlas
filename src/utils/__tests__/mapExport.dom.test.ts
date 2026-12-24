import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMapExport,
  getMapExportLayout,
  MAP_EXPORT_HEIGHT,
  MAP_EXPORT_SIZES,
  MAP_EXPORT_WIDTH,
  MapExportBlockedError,
  mapExportFilename,
  waitForMapExportReady,
  wrapExportLine,
  type MapExportReadinessTarget,
} from '../mapExport';

function mockCanvasContext() {
  const context = {
    fillStyle: '',
    font: '',
    textBaseline: '',
    textAlign: '',
    imageSmoothingEnabled: false,
    imageSmoothingQuality: 'low',
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    arcTo: vi.fn(),
    rect: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 8 })),
  } as unknown as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,atlas');
  vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['png'], { type: 'image/png' }) })));
  return context;
}

function sourceCanvas(width: number, height: number) {
  const source = document.createElement('canvas');
  Object.defineProperty(source, 'width', { value: width });
  Object.defineProperty(source, 'height', { value: height });
  return source;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('createMapExport', () => {
  it('creates the fixed landscape export size with a branded composition', async () => {
    const context = mockCanvasContext();
    const source = sourceCanvas(100, 100);
    const blob = await createMapExport({ source, title: 'Night service', lightMode: true });

    expect(blob.type).toBe('image/png');
    const [, , , , , dx, dy, dw, dh] = vi.mocked(context.drawImage).mock.calls[0] as unknown as number[];
    // The map sits in a frame with even side margins, between the heading and the footer.
    expect(dx).toBe(56);
    expect(dw).toBe(MAP_EXPORT_WIDTH - 112);
    expect(dy).toBeGreaterThan(100);
    expect(dy + dh).toBeLessThan(MAP_EXPORT_HEIGHT - 50);
    const texts = vi.mocked(context.fillText).mock.calls.map(call => call[0]);
    expect(texts).toEqual(expect.arrayContaining(['Night service', 'Explore the map at transitatlas.fyi']));
  });

  it('draws the whole phone screen without cropping or stretching it', async () => {
    const context = mockCanvasContext();
    const source = sourceCanvas(1170, 2532);
    await createMapExport({ source, title: 'Transit frequency', lightMode: true });

    const [, sx, sy, sw, sh, , , dw, dh] = vi.mocked(context.drawImage).mock.calls[0] as unknown as number[];
    expect([sx, sy, sw, sh]).toEqual([0, 0, 1170, 2532]);
    expect(dw).toBeLessThanOrEqual(1170);
    expect(dh).toBeLessThanOrEqual(2532);
    expect(Math.abs(dw / dh - 1170 / 2532)).toBeLessThan(0.002);
  });

  it('draws the place, filter lines and colour key', async () => {
    const context = mockCanvasContext();
    const source = sourceCanvas(1600, 1000);
    await createMapExport({
      source,
      title: 'Toronto',
      eyebrow: 'Transit frequency',
      lines: ['≤20 min · Saturday midday'],
      route: { label: 'Route 505 Dundas', color: '#15803d' },
      key: [{ color: '#22863a', label: '≤10m' }, { color: '#f59e0b', label: '≤20m' }],
      lightMode: true,
    });
    const texts = vi.mocked(context.fillText).mock.calls.map(call => call[0]);
    expect(texts).toEqual(expect.arrayContaining(['Toronto', 'Transit frequency', '≤20 min · Saturday midday', 'Route 505 Dundas', '≤10m', '≤20m']));
    expect(texts.some(text => /[A-Z]{4,}/.test(String(text).replace(/CARTO|ODbL/g, '')))).toBe(false);
  });
  it("draws the key as one pill its colours fill, edge to edge, with their words inside (CIV-4910)", async () => {
    const context = mockCanvasContext();
    const fills: { color: unknown; x: number; width: number; height: number }[] = [];
    vi.mocked(context.fillRect).mockImplementation((x, _y, width, height) => { fills.push({ color: context.fillStyle, x, width, height }); });
    const key = [{ color: '#22863a', label: '≤10 min' }, { color: '#f59e0b', label: '≤20 min' }, { color: '#6b7280', label: 'Infrequent' }];
    await createMapExport({ source: sourceCanvas(1600, 1000), title: 'Toronto', key, lightMode: true });
    const colours = key.map(k => fills.find(f => f.color === k.color)!);
    expect(new Set(colours.map(c => c.height)).size).toBe(1);
    for (let i = 1; i < colours.length; i++) expect(colours[i].x).toBe(colours[i - 1].x + colours[i - 1].width);
    const words = vi.mocked(context.fillText).mock.calls;
    key.forEach((k, i) => {
      const at = Number(words.find(c => c[0] === k.label)![1]);
      expect(at).toBeGreaterThan(colours[i].x);
      expect(at).toBeLessThan(colours[i].x + colours[i].width);
    });
  });
  it('draws a faded line\'s step at the opacity the map draws it (CIV-4910)', async () => {
    const context = mockCanvasContext();
    const alphas: unknown[] = [];
    vi.mocked(context.fillRect).mockImplementation(() => { if (context.fillStyle === '#9ca3af') alphas.push(context.globalAlpha); });
    await createMapExport({ source: sourceCanvas(1600, 1000), title: 'Chicago', key: [{ color: '#22863a', label: '≤10 min' }, { color: '#9ca3af', label: 'Part of the time', opacity: 0.5 }], lightMode: true });
    expect(alphas).toEqual([0.5]);
    expect(context.globalAlpha).toBe(1);
  });
  it('draws the data source line in full, above the tile credit', async () => {
    const context = mockCanvasContext();
    const source = sourceCanvas(1600, 1000);
    const line = 'Schedules from Toronto Transit Commission · updated Oct 8, 2026 · transitatlas.fyi';
    await createMapExport({ source, title: 'Toronto', citation: line, lightMode: true });
    const calls = vi.mocked(context.fillText).mock.calls;
    const sourceCall = calls.find(call => call[0] === line);
    const creditCall = calls.find(call => String(call[0]).startsWith('Map tiles by CARTO'));
    expect(sourceCall).toBeDefined();
    expect(Number(sourceCall![2])).toBeLessThan(Number(creditCall![2]));
  });
});

describe('wrapExportLine', () => {
  const measure = (text: string) => text.length * 10;

  it('wraps between filter parts instead of cutting text off', () => {
    expect(wrapExportLine(measure, '≤20 min · Saturday midday', 200)).toEqual(['≤20 min', 'Saturday midday']);
  });

  it('keeps every word when one part is wider than the image', () => {
    const lines = wrapExportLine(measure, 'Route 505 Dundas West to Broadview Station', 150);
    expect(lines.join(' ')).toBe('Route 505 Dundas West to Broadview Station');
    expect(lines.every(line => measure(line) <= 150)).toBe(true);
  });
});

describe('mapExportFilename', () => {
  it('uses lowercase letters, numbers and dashes only', () => {
    expect(mapExportFilename('atlas-montréal-20min-saturday-midday.png')).toBe('atlas-montreal-20min-saturday-midday.png');
    expect(mapExportFilename('  ')).toBe('atlas-map.png');
  });
});

describe('getMapExportLayout', () => {
  it('grows the header to fit the description lines', () => {
    const lines = { title: 'Toronto', lines: ['One', 'Two', 'Three'] };
    expect(getMapExportLayout(2880, 1800, MAP_EXPORT_SIZES[1], lines).headerHeight).toBeGreaterThan(getMapExportLayout(2880, 1800).headerHeight);
  });

  it('gives a phone image its own row for the selected route', () => {
    const text = { title: 'Toronto', lines: ['≤20 min'] };
    const withRoute = getMapExportLayout(1170, 2532, MAP_EXPORT_SIZES[1], { ...text, route: { label: 'Route 505 Dundas', color: '#15803d' } });
    const without = getMapExportLayout(1170, 2532, MAP_EXPORT_SIZES[1], text);
    expect(withRoute.headerHeight).toBeGreaterThan(without.headerHeight);
  });

  it('keeps text readable on a narrow phone image', () => {
    const layout = getMapExportLayout(390, 844, MAP_EXPORT_SIZES[2], { title: 'Toronto', lines: ['One', 'Two'] });
    expect(layout.scale).toBeLessThan(1);
    expect(layout.height).toBe(layout.headerHeight + layout.mapRect.height + layout.footerHeight);
  });

  it('adds a footer row for the data source only when there is one', () => {
    const text = { title: 'Toronto', citation: 'Schedules from 2 agencies · updated Sep 30, 2026 · transitatlas.fyi' };
    expect(getMapExportLayout(2880, 1800, MAP_EXPORT_SIZES[1], text).footerHeight).toBeGreaterThan(getMapExportLayout(2880, 1800, MAP_EXPORT_SIZES[1], { title: 'Toronto' }).footerHeight);
    const phone = getMapExportLayout(390, 844, MAP_EXPORT_SIZES[1], text);
    expect(phone.height).toBe(phone.headerHeight + phone.mapRect.height + phone.footerHeight);
  });

  it('keeps the preset size for landscape screens', () => {
    const layout = getMapExportLayout(2880, 1800);
    expect(layout.width).toBe(1600);
    expect(layout.height).toBe(900);
    expect(layout.stackedFooter).toBe(false);
  });

  it('matches a portrait screen shape for every preset and never upscales', () => {
    for (const size of MAP_EXPORT_SIZES) {
      for (const [w, h] of [[1170, 2532], [780, 1688], [390, 844]]) {
        const layout = getMapExportLayout(w, h, size);
        expect(layout.height).toBeGreaterThan(layout.width);
        expect(layout.sourceRect).toEqual({ x: 0, y: 0, width: w, height: h });
        expect(layout.mapRect.width).toBeLessThanOrEqual(w);
        expect(layout.mapRect.height).toBeLessThanOrEqual(h);
        expect(Math.abs(layout.mapRect.width / layout.mapRect.height - w / h)).toBeLessThan(0.005);
        expect(layout.height).toBe(layout.headerHeight + layout.mapRect.height + layout.footerHeight);
      }
    }
  });

  it('uses the full screen resolution when the preset would be larger', () => {
    const layout = getMapExportLayout(390, 844, MAP_EXPORT_SIZES[2]);
    expect(layout.mapRect.width).toBe(390);
    expect(layout.mapRect.height).toBe(844);
  });
});

function fakeMap(state: { loaded: boolean; tiles: boolean; moving?: boolean }) {
  let idleListener: (() => void) | null = null;
  const map: MapExportReadinessTarget = {
    loaded: () => state.loaded,
    areTilesLoaded: () => state.tiles,
    isMoving: () => state.moving ?? false,
    triggerRepaint: () => {
      setTimeout(() => {
        const listener = idleListener;
        idleListener = null;
        listener?.();
      }, 10);
    },
    once: (_type, listener) => {
      idleListener = listener;
    },
    off: () => {
      idleListener = null;
    },
  };
  return map;
}

describe('waitForMapExportReady', () => {
  it('waits for route data and map tiles before resolving', async () => {
    vi.useFakeTimers();
    const state = { loaded: false, tiles: false };
    let dataLoading = true;
    let resolved = false;
    const promise = waitForMapExportReady({
      map: fakeMap(state),
      isDataLoading: () => dataLoading,
      hasRenderedRoutes: () => true,
    }).then(() => {
      resolved = true;
    });

    await vi.advanceTimersByTimeAsync(2000);
    expect(resolved).toBe(false);
    dataLoading = false;
    await vi.advanceTimersByTimeAsync(2000);
    expect(resolved).toBe(false);
    state.loaded = true;
    state.tiles = true;
    await vi.advanceTimersByTimeAsync(1000);
    await promise;
    expect(resolved).toBe(true);
  });

  it('gives up with a plain message instead of hanging forever', async () => {
    vi.useFakeTimers();
    const promise = waitForMapExportReady({
      map: fakeMap({ loaded: false, tiles: false }),
      isDataLoading: () => true,
      hasRenderedRoutes: () => true,
      timeoutMs: 5000,
    });
    const assertion = expect(promise).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(6000);
    await assertion;
  });

  it('refuses to export a loaded view with no routes drawn', async () => {
    vi.useFakeTimers();
    const promise = waitForMapExportReady({
      map: fakeMap({ loaded: true, tiles: true }),
      isDataLoading: () => false,
      hasRenderedRoutes: () => false,
    });
    const assertion = expect(promise).rejects.toBeInstanceOf(MapExportBlockedError);
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    await expect(promise).rejects.toMatchObject({ reason: 'no-routes' });
  });

  it('saves a route-less image when routes are only hidden by filters', async () => {
    vi.useFakeTimers();
    let resolved = false;
    const promise = waitForMapExportReady({
      map: fakeMap({ loaded: true, tiles: true }),
      isDataLoading: () => false,
      hasRenderedRoutes: () => false,
      hasRouteData: () => true,
    }).then(() => {
      resolved = true;
    });
    // Still waits out the short grace in case routes are about to draw.
    await vi.advanceTimersByTimeAsync(1000);
    expect(resolved).toBe(false);
    await vi.advanceTimersByTimeAsync(4000);
    await promise;
    expect(resolved).toBe(true);
  });

  it('still refuses when route data failed, even with routes filtered out', async () => {
    await expect(waitForMapExportReady({
      map: fakeMap({ loaded: true, tiles: true }),
      isDataLoading: () => false,
      hasFailedData: () => true,
      hasRenderedRoutes: () => false,
      hasRouteData: () => true,
    })).rejects.toMatchObject({ reason: 'failed-networks' });
  });

  it('refuses to export when some route data failed to load', async () => {
    await expect(waitForMapExportReady({
      map: fakeMap({ loaded: true, tiles: true }),
      isDataLoading: () => false,
      hasFailedData: () => true,
      hasRenderedRoutes: () => true,
    })).rejects.toMatchObject({ reason: 'failed-networks' });
  });
});

describe('shareMapExport url tagging', () => {
  async function run(shareUtm: boolean) {
    vi.resetModules();
    vi.doMock('../../../shared/config', async () => {
      const actual = await vi.importActual<typeof import('../../../shared/config')>('../../../shared/config');
      return { ...actual, FEATURES: { ...actual.FEATURES, shareUtm } };
    });
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { share, canShare: () => true });
    window.history.replaceState(null, '', '/?lat=1&lon=2&z=3&utm_source=atlas_share&utm_medium=link');
    const mod = await import('../mapExport');
    await mod.shareMapExport(new Blob(['x']), 'Test');
    return share.mock.calls[0][0] as { url?: string };
  }
  afterEach(() => {
    vi.doUnmock('../../../shared/config');
    vi.unstubAllGlobals();
  });

  it('adds a tagged map url (replacing old tags) when the flag is on', async () => {
    const data = await run(true);
    const u = new URL(data.url!);
    expect(u.searchParams.get('lat')).toBe('1');
    expect(u.searchParams.getAll('utm_source')).toEqual(['atlas_share']);
    expect(u.searchParams.getAll('utm_medium')).toEqual(['image']);
  });

  it('sends no url when the flag is off', async () => {
    const data = await run(false);
    expect('url' in data).toBe(false);
  });
});

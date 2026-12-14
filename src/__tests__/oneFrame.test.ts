import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * One frame for every map view (CIV-1828; Ryan, 2026-11-17: "I am getting increasingly annoyed at the fact this seems to
 * be consistently different from the main app"). Studio is a view of the main map, as History is: App draws the one top
 * bar, and Studio's files build on the main map's components, never the separate map-app frame. A source scan, so a
 * second top bar or a second Studio route fails here before anyone sees it. The separate map-app frame
 * (components/MapApp) is deleted (CIV-3481: its last user, the Live tool page, is retired) and must not come back.
 */
const ROOT = join(import.meta.dirname, '..', '..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const sourceFiles = (dir: string): string[] => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  if (e.isDirectory()) return e.name === '__tests__' ? [] : sourceFiles(p);
  return /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
});
const SRC = sourceFiles('src');

describe('one frame for every map view (CIV-1828)', () => {
  it('draws the top bar only in App', () => {
    // styles.ts and mapOverlayLayout.ts define and list the slot; only App may place it.
    const placing = SRC.filter(f => !['src/appView/AppHeaderBar.tsx', 'src/styles.ts', 'src/mapOverlayLayout.ts'].includes(f))
      .filter(f => /MAP_TOP_BAR_SLOT|data-map-overlay="top-bar"/.test(read(f)));
    expect(placing).toEqual([]);
    expect(read('src/appView/AppHeaderBar.tsx')).toMatch(/MAP_TOP_BAR_SLOT[\s\S]*data-map-overlay="top-bar"/);
  });

  it('builds Studio on the main map\'s components: no map-app frame, no hand-made chips', () => {
    const studio = sourceFiles('src/apps/studio');
    expect(studio.length).toBeGreaterThan(0);
    const offending = studio.filter(f => /components\/MapApp|from '\.\.\/MapApp|topBarChipClass/.test(read(f))).map(f => relative(ROOT, join(ROOT, f)));
    expect(offending).toEqual([]);
  });

  it('has no separate map-app frame at all (CIV-3481)', () => {
    expect(readdirSync(join(ROOT, 'src/components'))).not.toContain('MapApp');
  });

  it('opens /studio inside App, never as a page of its own', () => {
    const main = read('src/main.tsx');
    // Its earlier addresses may redirect to it; nothing else names its path in a route.
    const routes = main.split('\n').filter(l => /<Route\b/.test(l) && /FEATURE_ROUTES\.studio\b|['"]\/studio['"]/.test(l));
    expect(routes.filter(l => !/element=\{<Navigate to=\{FEATURE_ROUTES\.studio\}/.test(l))).toEqual([]);
    expect(main).not.toMatch(/StudioPage|apps\/studio/);
    expect(read('src/appView/appRoutes.ts')).toMatch(/\[FEATURE_ROUTES\.studio\]: 'studio'/);
  });

  it('leaves the map, the agency, the route and the address to the Studio frame (CIV-1925)', () => {
    // Pages supply their panel and their own chips; the frame (Studio.tsx, StudioMapFrame.tsx) owns the rest.
    const frame = ['src/apps/studio/Studio.tsx', 'src/context/StudioMapFrame.tsx'];
    const pages = sourceFiles('src/apps/studio').filter(f => !frame.includes(f));
    const rules: [string, RegExp][] = [
      ['reads or writes the address', /useSearchParams|setSearchParams|syncUrlParams/],
      ['builds its own frame key', /frameKey\s*[:=]\s*`/],
      ['keeps its own framing memory', /framedMemory\s*[:=]\s*useRef/],
      ['picks or remembers the agency', /saveStudioAgency|getSavedStudioAgency|studioAgencyFrom\(/],
      ['makes its own loading panel (ViewLoadingPanel is the one)', /kind="loading"|loadingText\(/],
    ];
    const offending = pages.flatMap(f => rules.filter(([, re]) => re.test(read(f))).map(([what]) => `${f}: ${what}`));
    expect(offending).toEqual([]);
    expect(read('src/apps/studio/Studio.tsx')).toMatch(/StudioMapFrameProvider/);
  });

  it('places every view\'s sidebar card from the one shared frame, not props (CIV-1925)', () => {
    const views = ['src/apps/History.tsx', ...sourceFiles('src/apps/history'), 'src/apps/live/LiveVehicles.tsx', ...sourceFiles('src/apps/live/liveVehicles'), 'src/components/ResearchInfo.tsx', ...sourceFiles('src/apps/studio')];
    const offending = views.filter(f => /\bsidebarLeft\b|\bsearchBarWidth\b|sidebarFrameStyle\(/.test(read(f)));
    expect(offending).toEqual([]);
  });

  // CIV-1821 (Ryan: "why the fuck are we doing things differently here"), moved here from the deleted map-app frame's test
  // (CIV-3486): Studio places its overlays in the regular map's slots with the regular map's components.
  it('puts Studio\'s key, note and chips in the regular map\'s slots and components (CIV-1821)', () => {
    expect(read('src/apps/studio/Fleet.tsx')).toContain('<MapLegendCard');
    expect(read('src/components/ui/MapLegendCard.tsx')).toContain('MAP_LEGEND_SLOT');
    // CIV-4685: the key takes its edge from the slot only, never an inline sidebar edge.
    expect(read('src/components/ui/MapLegendCard.tsx')).not.toMatch(/sidebarFrameStyle|useSidebarFrame|--sidebar-left/);
    expect(read('src/components/ui/MapNote.tsx')).toContain('MAP_NOTICE_SLOT');
    // The top-bar menus are the main map's chip (Ryan: "Are the pills in Studio different design than elsewhere").
    expect(read('src/components/Interval/FilterChips.tsx')).toContain('topBarChipClass');
  });

  it('places nothing over the map by hand in Studio: no edge offsets outside the slot table (CIV-1821)', () => {
    // Menus open under their pill (top-full, left-0 / right-0), which is not a map placement.
    const offsets = ['src/apps/studio/Fleet.tsx', 'src/apps/studio/Live.tsx']
      .flatMap(f => read(f).split('\n').map((line, i) => [f, i + 1, line] as const))
      .filter(([, , line]) => /\b(top|bottom|left|right)-(\d|\[)/.test(line) && !/\/\/|^\s*\*/.test(line.trim().slice(0, 2)))
      .map(([f, n, line]) => `${f}:${n}: ${line.trim()}`);
    expect(offsets).toEqual([]);
  });
});

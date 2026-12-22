import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * CIV-6304 step 7 (CIV-6470; Ryan: "Do we need to refactor anything in Studio to share code with the regular map?"): Live
 * (/apps/live) and Studio's Live (/studio/live) put the same screen together from the same Live pieces. Each page's own
 * wiring (Live: LiveVehicles.tsx and the hooks only it uses; Studio: studio/Live.tsx and the studio files it reaches) may
 * import a Live piece (anything under src/apps/live/, a useLive* hook, a Live context) the other doesn't only when the
 * difference is listed below with its reason. A new piece wired into one page alone fails here: wire it into both, or
 * list it with Ryan's reason. As CIV-6304's steps 3, 5 and 6 share more, entries under "not yet shared" come off.
 */
const ROOT = join(__dirname, '..', '..');
const LIVE_ENTRY = 'src/apps/live/LiveVehicles.tsx';
const STUDIO_ENTRY = 'src/apps/studio/Live.tsx';

/** Live pieces only main Live wires, and why. */
const LIVE_ONLY: Record<string, string> = {
  // Wanted, one-agency feed: main Live reads every agency in view and lists its cities; Studio's Live reads its one agency.
  useLiveFeedStatus: 'one-agency feed', useLiveGapsNowMany: 'one-agency feed', MIN_LIVE_ZOOM: 'one-agency feed',
  anyFeedUnanswered: 'one-agency feed', LiveCityList: 'one-agency feed', BrowseLiveAgenciesLink: 'one-agency feed',
  // Wanted, running list without search: main Live's list searches routes and vehicle numbers.
  useLiveListModel: 'running list without search',
  // Wanted, phone sheet: main Live's own frame (its header dot, phone sheet, empty panel and link hand-off).
  LiveHeaderDot: 'phone sheet', LiveNothingActive: 'phone sheet', LiveRouteFallbackCard: 'phone sheet', useLiveRouteRequest: 'phone sheet',
};
/** Live pieces only Studio's Live wires, and why. */
const STUDIO_ONLY: Record<string, string> = {
  // Wanted, what only Studio has (CIV-6304): its week figures, this week against last, its Views and period chips.
  useLiveBody: 'Studio figures', DataUpTo: 'Studio figures', FiguresCard: 'Studio figures', FigureNotes: 'Studio figures',
  FIGURE_HEAD: 'Studio figures', FIGURE_MAIN: 'Studio figures', FIGURE_OTHER: 'Studio figures', FIGURE_ROW_LABEL: 'Studio figures',
  FIGURE_SCOPE_HEAD: 'Studio figures', STUDIO_MAP_MEASURES: 'Studio figures', PanelSectionsProvider: 'Studio figures',
  usePanelSections: 'Studio figures', WidgetPanel: 'Studio figures', useLiveBand: 'Studio figures', LIVE_BAND_KEYS: 'Studio figures',
  livePeriodChoices: 'Studio figures', studioScope: 'Studio figures',
  // Wanted, one-agency feed (main Live's is useLiveFeedStatus, above). The mode filter reads the agency card's pills.
  useLiveFeeds: 'one-agency feed', useStatusFeeds: 'one-agency feed', useLiveGapsNow: 'one-agency feed', useLiveAgencyName: 'one-agency feed',
  // Wanted, running list without search: Studio lists the routes running now, in view.
  useGroupsInView: 'running list without search', liveRouteDisplayName: 'running list without search',
  // Not yet shared: RouteRightNow reads the route's schedule a second time; step 5 (CIV-6468) moves it into the shared rows.
  useLiveRouteSchedule: 'not yet shared (CIV-6468)',
};

const EXT = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
function resolve(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = normalize(join(dirname(from), spec));
  for (const e of EXT) if (existsSync(join(ROOT, base + e)) && statSync(join(ROOT, base + e)).isFile()) return base + e;
  return null;
}
/** Each value import of a file: its name and the file it comes from (types left out). */
function imports(file: string): Array<{ name: string; from: string | null }> {
  const src = readFileSync(join(ROOT, file), 'utf8');
  const out: Array<{ name: string; from: string | null }> = [];
  for (const m of src.matchAll(/import\s+(type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s+'([^']+)'/g)) {
    if (m[1]) continue;
    const from = resolve(file, m[4]);
    if (m[2]) out.push({ name: m[2], from });
    for (const part of (m[3] ?? '').split(',')) {
      const n = part.trim();
      if (n && !n.startsWith('type ')) out.push({ name: n.split(/\s+as\s+/)[0].trim(), from });
    }
  }
  for (const m of src.matchAll(/import\('([^']+)'\)/g)) out.push({ name: '(lazy)', from: resolve(file, m[1]) });
  return out;
}
/** A page's own wiring: its entry, then the files it reaches that `own` accepts. */
function wiring(entry: string, own: (f: string) => boolean): string[] {
  const files = [entry];
  for (let i = 0; i < files.length; i++) {
    for (const { from } of imports(files[i])) if (from && own(from) && !files.includes(from)) files.push(from);
  }
  return files;
}
const isPiece = (f: string | null) => !!f && (f.startsWith('src/apps/live/') || f.startsWith('src/hooks/useLive') || f.startsWith('src/context/Live'));
function pieces(files: string[]): Set<string> {
  return new Set(files.flatMap(f => imports(f)).filter(i => i.name !== '(lazy)' && isPiece(i.from) && !files.includes(i.from!)).map(i => i.name));
}

const studio = wiring(STUDIO_ENTRY, f => f.startsWith('src/apps/studio/') && !f.includes('__tests__'));
const studioReaches = new Set(studio.flatMap(f => imports(f).map(i => i.from)));
// Main Live's hooks that Studio doesn't call itself are Live's wiring, as LiveVehicles.tsx is.
const live = wiring(LIVE_ENTRY, f => f.startsWith('src/apps/live/liveVehicles/use') && !studioReaches.has(f));

describe('Live and Studio’s Live wire the same Live pieces (CIV-6304)', () => {
  const L = pieces(live), S = pieces(studio);
  it('every piece only main Live wires is listed with its reason', () => {
    expect([...L].filter(n => !S.has(n) && !(n in LIVE_ONLY)).sort()).toEqual([]);
  });
  it('every piece only Studio’s Live wires is listed with its reason', () => {
    expect([...S].filter(n => !L.has(n) && !(n in STUDIO_ONLY)).sort()).toEqual([]);
  });
  it('the lists hold no stale entry: each listed piece is still wired on its page alone', () => {
    expect(Object.keys(LIVE_ONLY).filter(n => !L.has(n) || S.has(n)).sort()).toEqual([]);
    expect(Object.keys(STUDIO_ONLY).filter(n => !S.has(n) || L.has(n)).sort()).toEqual([]);
  });
});

/**
 * CIV-6170: Live follows every TTC route (CIV-6088) and the weekly analysis covers every route (CIV-5248), but the
 * daily cloud Studio build still fetched and collected only the old 33 hand list, so routes outside it had no
 * "min apart now", no live gap colours and no Studio week figures. Guard: the Studio build takes the routes the
 * analysis wrote (as the agency summary reads them), fetches every route, and analyses three at a time as the
 * weekly run does; the gaps-now reader works through the summary's routes a few at a time instead of holding
 * every route's analysis file at once. The old list itself stays only for the v1 archive filter and the analysis
 * run's failure gate.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(import.meta.dirname, '../..', p), 'utf8');

describe('the daily Studio build covers every analysed TTC route (CIV-6170)', () => {
  const src = read('scripts/studio/studio-live-cloud.ts');

  it('no hand-kept TTC list limits the fetch or the routes collected', () => {
    expect(src).not.toMatch(/LIVE_TTC_FOLLOWED_ROUTES/);
    expect(src).not.toMatch(/'--routes'/);
    // The routes collected are the analysis files this run wrote, named as the summary names them.
    expect(src).toMatch(/readdirSync\(outDir\)\.filter\(f => \/\^ttc-\[A-Za-z0-9\]\+-segments\\\.json\$\//);
  });

  it('analyses three routes at a time, as the weekly run does', () => {
    expect(src).toMatch(/LIVE_ANALYZE_JOBS: '3'/);
  });
});

describe('no Live or Studio reader is gated by a hand-kept TTC route list (CIV-6170)', () => {
  // The build-time places that still name the checked streetcars (the summary's missing-file report and the
  // prerendered report pages) are writers, not readers, and are not in this list.
  const readers = [
    'src/components/Interval/map/useRouteStyling.ts',
    'local-api/live-segments.ts',
    'local-api/live-dashboard.ts',
    'local-api/live-agency.ts',
    'local-api/live-gaps-now.ts',
    'shared/liveDashboard.ts',
    'src/hooks/useMcpDataFreshness.ts',
  ];

  it('the known readers read the listing, the summary or the analyse-all agencies instead', () => {
    for (const p of readers) expect(read(p), p).not.toMatch(/LIVE_ANALYSIS_ROUTES|hasLiveAnalysis|agencyHasLiveAnalysis/);
  });

  it('Live draws every route of an analyse-all agency, not a hand-kept set', () => {
    expect(read('src/components/Interval/map/useRouteStyling.ts')).toMatch(/LIVE_ANALYSE_ALL_ROUTES/);
  });

  it('report page shells cover every route in the published summary, not only the checked streetcars', () => {
    const src = read('scripts/prerender-routes.ts');
    expect(src).toMatch(/summary\.routes\.map/);
    expect(src).toMatch(/summary\.held \?\? \[\]\)\.map/);
  });
});

describe('the gaps-now reader reads every summary route a few at a time (CIV-6170)', () => {
  const src = read('local-api/live-gaps-now.ts');

  it('no hand-kept TTC list limits it, and it does not read every route at once', () => {
    expect(src).not.toMatch(/LIVE_TTC_FOLLOWED_ROUTES/);
    expect(src).not.toMatch(/Promise\.all\(summary\.routes\.map/);
    expect(src).toMatch(/for \(let i = 0; i < summary\.routes\.length; i \+= ROUTES_AT_A_TIME\)/);
    expect(src).toMatch(/summary\.routes\.slice\(i, i \+ ROUTES_AT_A_TIME\)/);
  });
});

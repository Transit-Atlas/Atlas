// CIV-7730: the release saves the card's steady numbers and faded marks in the agency's file, and every reader uses them.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { agencyDayFileName, joinAgencyDays, splitAgencyDays } from '../../shared/agencyDayFiles';
import { normalizeRouteFilterFeatures } from '../../shared/routeFilterNormalize';
import * as readings from '../../shared/routeListRange';
import { CARD_MARKS_VERSION, forgetSavedMarks } from '../../shared/steadyCardRows';
import translink410 from '../../shared/__tests__/fixtures/translink-410-weekday.json';
import cta35 from '../../shared/__tests__/fixtures/cta-35-weekday.json';
import { saveCardMarks } from '../saveCardMarks';
import { compareAgencySides, compareSides, type Side } from '../../scripts/audit/compare-dry-runs';
import { OWN_MAP_COLOURS } from '../../scripts/audit/mapColourDiffs';
import { marksVerdict, marksVersionOf, overstatedMarks, withoutSavedMarks } from '../../scripts/audit/savedMarksCheck';

type Props = Record<string, unknown>;
type F = { geometry: { type: string }; properties: Props };
/** TransLink 410 has a steady number, CTA 35 a faded mark. */
const published = () => structuredClone([...translink410.features, ...cta35.features]) as unknown as F[];
const marksOf = (features: F[]) => features.map(f => [f.properties.steadyRowHeadwayByPeriod ?? null, f.properties.partPeriodLineByPeriod ?? null]);
const loaded = (features: F[]) => { normalizeRouteFilterFeatures(features); return features; };
const saved = () => { const features = published(); saveCardMarks(features); return features; };
const steady = (features: F[]) => features.find(f => f.properties.steadyRowHeadwayByPeriod)!.properties.steadyRowHeadwayByPeriod as Record<string, number>;

describe('CIV-7730: marks saved with the release', () => {
  it('are the ones a browser would work out, and nothing else in the file changes', () => {
    const features = saved();
    expect(marksOf(features)).toEqual(marksOf(loaded(published())));
    expect(marksOf(features).some(([number]) => number)).toBe(true);
    expect(marksOf(features).some(([, faded]) => faded)).toBe(true);
    for (const f of features) for (const key of ['steadyRowHeadwayByPeriod', 'partPeriodLineByPeriod', 'cardMarksVersion']) delete f.properties[key];
    expect(features).toEqual(published());
  });

  it('are used as they are when the version matches: a saved number wins over a newly worked out one', () => {
    const features = saved();
    steady(features).midday = 20;
    expect(steady(loaded(features)).midday).toBe(20);
    expect(steady(loaded(features)).midday).toBe(20);
  });

  it('are worked out again when the version differs', () => {
    const features = saved();
    steady(features).midday = 20;
    for (const f of features) if (f.properties.cardMarksVersion) f.properties.cardMarksVersion = CARD_MARKS_VERSION + 1;
    expect(steady(loaded(features)).midday).toBe(15);
  });

  it('are worked out when the file has none, as an older release does', () => {
    expect(steady(loaded(published())).midday).toBe(15);
  });

  it('say "checked, none" too, so a route with no marks is not checked again', () => {
    const features = saved();
    const none = features.filter(f => f.geometry.type === 'LineString' && !f.properties.steadyRowHeadwayByPeriod && !f.properties.partPeriodLineByPeriod);
    expect(none.length).toBeGreaterThan(0);
    expect(none.every(f => f.properties.cardMarksVersion === CARD_MARKS_VERSION)).toBe(true);
    const work = [vi.spyOn(readings, 'cardRowLines'), vi.spyOn(readings, 'cardRowReadings')];
    loaded(features);
    expect(work.map(w => w.mock.calls.length)).toEqual([0, 0]);
    loaded(published());
    expect(work.reduce((n, w) => n + w.mock.calls.length, 0)).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it('a route-day with one line missing its version is worked out again whole', () => {
    const features = saved();
    steady(features).midday = 20;
    delete features.find(f => f.geometry.type === 'LineString' && f.properties.steadyRowHeadwayByPeriod == null && f.properties.routeId === features.find(x => x.properties.steadyRowHeadwayByPeriod)!.properties.routeId)!.properties.cardMarksVersion;
    expect(steady(loaded(features)).midday).toBe(15);
  });

  it('the build works them out afresh, whatever the file came with', () => {
    const features = saved();
    steady(features).midday = 20;
    // And a mark on a line that should have none is dropped, not kept.
    const none = features.find(f => f.geometry.type === 'LineString' && !f.properties.steadyRowHeadwayByPeriod && !f.properties.partPeriodLineByPeriod)!;
    Object.assign(none.properties, { steadyRowHeadwayByPeriod: { midday: 5 }, partPeriodLineByPeriod: { midday: true } });
    saveCardMarks(features);
    expect(steady(features).midday).toBe(15);
    expect(marksOf(features)).toEqual(marksOf(saved()));
  });

  it('survive the split into day files, read with the shared file or alone', () => {
    const features = saved();
    steady(features).midday = 20;
    const split = splitAgencyDays({ features } as never) as unknown as { shared: { features: F[] }; days: Record<string, { features: F[] }> };
    expect(agencyDayFileName('x', 'Weekday')).toBe('x-day-weekday.json');
    expect(steady(loaded(structuredClone(split.days.Weekday.features))).midday).toBe(20);
    expect(steady(loaded(joinAgencyDays(split.shared as never, Object.values(split.days) as never).features as unknown as F[])).midday).toBe(20);
  });

  it('the release build saves them before it writes the file, its day files and the tiles', () => {
    const build = readFileSync('pipeline/build-pmtiles.ts', 'utf8');
    const at = (text: string) => { const i = build.indexOf(text); expect(i, text).toBeGreaterThan(0); return i; };
    const save = at('saveCardMarks(data.features)');
    for (const later of ['`${slug}.json`), JSON.stringify(data)', 'splitAgencyDays(data', 'prepareAgencyRouteFeaturesForTiles(data.features']) expect(at(later)).toBeGreaterThan(save);
  });
});

describe('CIV-7730: a change that would leave overstated numbers on the cards fails the all-agency comparison', () => {
  const base = () => loaded(published());
  /** This code, then a change to the steady number. */
  const changed = (to: number | null) => (features: F[]) => {
    loaded(features);
    for (const f of features) {
      const s = f.properties.steadyRowHeadwayByPeriod as Record<string, number> | undefined;
      if (s?.midday == null) continue;
      if (to == null) delete s.midday; else s.midday = to;
    }
  };
  const found = (to: number | null) => overstatedMarks('translink', base(), changed(to) as never);

  it('finds a number removed or made longer, and names the row', () => {
    expect(found(null)).toEqual([expect.stringMatching(/^translink .*410.* to Brighouse Station, midday: every 15 min -> no number$/)]);
    expect(found(20)).toEqual([expect.stringMatching(/midday: every 15 min -> every 20 min$/)]);
  });

  it('lets a shorter number and no change wait for the refresh', () => {
    expect(found(12)).toEqual([]);
    expect(overstatedMarks('translink', base())).toEqual([]);
  });

  it('reads the code again even where the base file says its marks were saved', () => {
    const features = loaded(saved());
    steady(features).midday = 10;
    expect(overstatedMarks('translink', features)).toEqual([expect.stringMatching(/every 10 min -> every 15 min$/)]);
  });

  it('the comparison itself collects them, at each agency and over all of them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'marks-7730-'));
    const side = (name: string, features: F[]): Side => {
      const file = join(dir, `${name}.json`);
      writeFileSync(file, JSON.stringify({ type: 'FeatureCollection', features }));
      return { dir, agencies: new Map([['translink', file]]), stopsMeta: new Map(), stopEdges: new Map(), sections: new Map(), stretches: new Map(), periodFigures: null, tripsSummary: null, report: null, flags: [], settingsDir: null };
    };
    const old = saved();
    steady(old).midday = 10;
    const base = side('base', old), change = side('change', saved()), row = [expect.stringMatching(/every 10 min -> every 15 min$/)];
    expect(compareAgencySides('translink', base, change, undefined, undefined, undefined, 1).overstated).toEqual(row);
    expect(compareSides(base, change, undefined, undefined, undefined, undefined, 1).overstated).toEqual(row);
    expect(compareSides(base, change).overstated).toEqual([]);
    // CIV-8091: whatever the other comparisons leave on the rows they read, the numbers are worked out from the file itself.
    const leavesMarks = { ...OWN_MAP_COLOURS, routeFilterColourHeadway: (props: Props, period: never) => {
      delete props.rowSteadyByPeriod;
      return OWN_MAP_COLOURS.routeFilterColourHeadway(props, period);
    } } as unknown as typeof OWN_MAP_COLOURS;
    const colours = { base: leavesMarks, change: OWN_MAP_COLOURS };
    expect(compareAgencySides('translink', change, change, undefined, undefined, colours, 1).overstated).toEqual([]);
    expect(compareAgencySides('translink', base, change, undefined, undefined, colours, 1).overstated).toEqual(row);
    rmSync(dir, { recursive: true });
  });

  it('fails only when the version was not raised', () => {
    expect(marksVerdict(['a row'], 1, 1)).toMatchObject({ fails: true, note: expect.stringContaining('a row') });
    expect(marksVerdict(['a row'], 1, 2)).toMatchObject({ fails: false, note: expect.stringContaining('a row') });
    expect(marksVerdict(['a row'], 2, 1).fails).toBe(true);
    expect(marksVerdict([], 1, 1).fails).toBe(false);
    expect(marksVerdict(['a row'], null, 1).fails).toBe(false);
  });

  it("reads each checkout's version, and none from one that saves no marks", () => {
    expect(marksVersionOf('.')).toBe(CARD_MARKS_VERSION);
    expect(marksVersionOf('pipeline')).toBeNull();
    const dir = mkdtempSync(join(tmpdir(), 'marks-7730-'));
    mkdirSync(join(dir, 'shared'));
    writeFileSync(join(dir, 'shared/steadyCardRows.ts'), 'export const CARD_MARKS_VERSION: number = 1;');
    expect(() => marksVersionOf(dir)).toThrow(/could not be read/);
    rmSync(dir, { recursive: true });
  });

  it('the comparison stops with an error on it, and the run page still gets the summary', () => {
    expect(readFileSync('scripts/audit/compare-dry-runs.ts', 'utf8')).toMatch(/if \(marks\.fails\) \{[\s\S]{0,300}process\.exitCode = 1;/);
    expect(readFileSync('.github/workflows/dryrun-tag.yml', 'utf8')).toMatch(/^\s+trap 'cat tmp\/compare\/summary\.md >> "\$GITHUB_STEP_SUMMARY"' EXIT\n\s+npx tsx scripts\/audit\/compare-dry-runs\.ts/m);
  });

  it('audits that compare two versions of the code ignore saved marks', () => {
    // CIV-8074: right before the file is read, since the reading is what uses the saved marks.
    for (const file of ['scripts/audit/map-unmoved.ts', 'scripts/audit/audit-card-text.ts']) expect(readFileSync(file, 'utf8')).toMatch(/^\s+forgetSavedMarks\(.*\n\s+(?:code\.)?normalizeRouteFilterFeatures\(/m);
    // card-compare writes an agency's file in two places, the release's and --change-data's, and neither as it came.
    const compare = readFileSync('scripts/audit/card-compare.ts', 'utf8');
    expect(compare).toContain("name === `${slug}.json` ? withoutSavedMarks(body) : body");
    expect(compare).toContain("writeFileSync(join(dir, `${slug}.json`), withoutSavedMarks(readFileSync(join(from, `${slug}.json`), 'utf8')))");
    // CIV-8074: and the changed side reads that copy, never --change-data's own folder.
    expect(compare).toContain("const afterData = changeData ? join(work, 'change-data') : dataDir;");
    expect(compare).toContain('batch = changedData(afterData, batch);');
    expect(compare).toMatch(/out: join\(work, 'change'\), data: afterData \}/);
    const planted = saved();
    steady(planted).midday = 5;
    expect(steady(loaded(structuredClone(planted))).midday).toBe(5);
    expect(steady(loaded((JSON.parse(withoutSavedMarks(JSON.stringify({ features: planted }))) as { features: F[] }).features)).midday).toBe(15);
    const features = saved();
    forgetSavedMarks(features);
    expect(features.some(f => 'cardMarksVersion' in f.properties)).toBe(false);
  });
});

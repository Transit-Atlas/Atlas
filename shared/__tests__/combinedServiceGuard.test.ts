import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks } from './onlyShrinks';

// CIV-1092: every rule that combines several trips, branches or routes into one figure lives in
// shared/combinedService.ts. This fails if one is written again anywhere else: a sum of frequencies (1 / wait),
// a bunched-departure collapse or constant, a pooled evenness test from its two numbers, or a second average rider wait. (pipeline/routeGrading.ts riderWait reads one stop's own list, not a combination.)
const root = join(__dirname, '../..');
const MODULE = 'shared/combinedService.ts';
const DIRS = ['src', 'shared', 'pipeline', 'mcp', 'scripts', 'api', 'local-api', 'workers'];

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

const RULES: Array<{ what: string; pattern: RegExp }> = [
  // CIV-4257: trips an hour (60 / wait) are a frequency too, so '+ 60 /' and '60 / (60 / ' count.
  { what: 'a sum of frequencies (1 / wait or 60 / wait)', pattern: /(sum|total|acc|freq\w*|perMinute)\s*\+\s*1\s*\/|\+=\s*1\s*\/|\+\s*60\s*\/|\+=\s*60\s*\/|60\s*\/\s*\(\s*60\s*\//i },
  { what: 'a bunched-departure collapse', pattern: /function\s+collapseBunched|BUNCHED_DEPARTURE_MINUTES\s*=|BUNCHED_MINUTES\s*=\s*\d/ },
  { what: 'the pooled evenness test written out', pattern: /POOLED_MAX_GAP_RATIO\s*\*|POOLED_MAX_GAP_TYPICAL_RATIO\s*\*/ },
  { what: 'a second combining method', pattern: /function\s+(combinedWait|averageRiderWait|pooledReading|pooledListIsEven|gapFitsMean|gapFitsValue)\b|const\s+(pooledListIsEven|gapFitsMean|gapFitsValue)\s*=/ },
];

describe('combined service guard (CIV-1092)', () => {
  const files = DIRS.flatMap(d => sources(join(root, d))).map(p => ({ rel: relative(root, p), text: readFileSync(p, 'utf8') }));

  it('reads real source files', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some(f => f.rel === MODULE)).toBe(true);
  });

  for (const { what, pattern } of RULES) {
    it(`no ${what} outside ${MODULE}`, () => {
      const hits = files
        .filter(f => f.rel !== MODULE)
        .flatMap(f => f.text.split('\n').map((line, i) => ({ line, at: `${f.rel}:${i + 1}` })))
        .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line))
        .map(({ at, line }) => `${at}: ${line.trim()}`);
      expect(hits).toEqual([]);
    });
  }

  // CIV-5146 (Ryan, 2026-12-11, "1 and next?"): two trips a minute apart are two chances to board; only same-minute trips
  // are one. Neither the one-minute merge nor its steady-stream exception may come back, here or anywhere.
  it('no one-minute merge anywhere, this module included (CIV-5146)', () => {
    const hits = files
      .flatMap(f => f.text.split('\n').map((line, i) => ({ line, at: `${f.rel}:${i + 1}` })))
      .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && /BUNCHED_DEPARTURE_MINUTES|STEADY_STREAM_MAX_MINUTES|withinAMinute/.test(line))
      .map(({ at, line }) => `${at}: ${line.trim()}`);
    expect(hits).toEqual([]);
    expect(files.find(f => f.rel === MODULE)!.text).toMatch(/export function collapseBunched\(sorted: readonly number\[\]\): number\[\]/);
  });

  it('catches the copies this module replaced', () => {
    const copies = [
      'const perMinute = waits.reduce((sum, wait) => sum + 1 / wait, 0);',
      'const segmentTotalFreq = segments.reduce((sum, segment) => sum + 1 / segment.headway, 0);',
      '    const total = segs.reduce((n, seg) => n + 60 / seg.headway, 0);',
      '      if (same) same.headway = 60 / (60 / same.headway + trips);',
      'export const BUNCHED_DEPARTURE_MINUTES = 1;',
      '    && gap <= Math.max(POOLED_MAX_GAP_RATIO * hw, Math.round(hw) + POOLED_MAX_GAP_GRACE_MINUTES);',
      'export function riderWait(times: readonly number[], start: number, end: number): number | null {'.replace('riderWait', 'averageRiderWait'),
    ];
    for (const line of copies) expect(RULES.some(r => r.pattern.test(line)), line).toBe(true);
  });

  it('the module itself holds each method', () => {
    const text = files.find(f => f.rel === MODULE)!.text;
    for (const name of ['combinedPerMinute', 'pooledReading', 'averageRiderWait', 'collapseBunched', 'pooledListIsEven']) {
      expect(text).toMatch(new RegExp(`export (function|const) ${name}\\b`));
    }
  });

  // CIV-3616 (refactor Phase 0, CIV-3534 §3): a sum of departures or trips written out by hand (a summing reduce or a +=
  // on a line about departures, trips or hourly counts) combines branches with no named rule. Today's sites (the MCP's
  // branchesOf, pipeline/vehiclePatterns.ts and others) are a baseline per file that can only shrink; a new file or a
  // further sum fails. Comments don't count.
  const SUM = /\.reduce\(\s*\(\s*\w+\s*,\s*[^)]*\)\s*=>\s*\w+!?\s*\+|\+=/;
  const ABOUT_DEPARTURES = /departure|\btrips?\b|tripCount|ByHour|perHour/i;
  // CIV-3849: a for loop's step (`k += 3`) and a one-at-a-time counter (`+= 1`) add nothing up.
  const notASum = (line: string) => line.replace(/\bfor\s*\([^;]*;[^;]*;[^)]*\)/g, 'for ()').replace(/\+=\s*1\s*;/g, ';');
  const isDepartureSum = (line: string) => SUM.test(notASum(line)) && ABOUT_DEPARTURES.test(line);
  // CIV-3864: tallies that add up counts but combine no branches into a service figure, so they are not departure sums.
  // Each is named by file and the text of its line, with the reason.
  const TALLIES: Array<{ file: string; line: string; why: string }> = [
    { file: 'pipeline/backfill-history-v2.ts', line: 'trips.total += st.total; trips.emptyShapeId += st.emptyShapeId; trips.unknownShapeId += st.unknownShapeId;', why: 'feed-quality counters (trips with no or unknown shape id) merged across a supplemental feed; no service is combined' },
    { file: 'pipeline/shape-selection.ts', line: 'cluster.trips += e.trips;', why: 'trips per cluster of near-equal-length shapes, used only to decide which shapes are short turns; the clusters are one route direction, not branches sharing a stretch' },
    { file: 'scripts/live/segment-delay/v3-runtime.ts', line: 'g.ids.add(p.p.id); g.trips += p.trips;', why: 'trips per group of shapes that share one stop list (one pattern, listed so the busiest pattern ranks first); the groups are never added together, so no branches are combined' },
    { file: 'scripts/live/rt-direction-check.ts', line: 'bad.reduce((n, r) => n + r.mismatched, 0)', why: 'how many compared trips have a realtime direction_id that differs from the static feed; a data-quality count in a report, not service' },
    { file: 'shared/periodActiveRanges.ts', line: 'Object.entries(byHour).reduce((sum, [hour, n]) =>', why: 'one direction\'s own buses over some hours, only to tell which of its two hourly counts holds more; no branches are combined and no figure is shown (CIV-7057)' },
    { file: 'shared/routeCardModel.ts', line: 'settingOff(g.source).reduce((sum, row) => sum + row.trips, 0) > passing', why: 'whether more of a direction\'s buses set off than pass the card\'s stop, to pick which rows to show; the sum is never shown (CIV-7057)' },
  ];
  const isTally = (rel: string, line: string) => TALLIES.some(t => t.file === rel && line.includes(t.line));
  it('catches a hand-written departure sum', () => {
    for (const line of ['const total = branches.reduce((s, q) => s + q.departures, 0);', 'trips += row.departuresInDay;', 'const n = Object.values(row.departuresByHour).reduce((a, b) => a + b, 0);']) {
      expect(isDepartureSum(line), line).toBe(true);
    }
    for (const line of ['for (const [, , , v] of t.trips) for (let k = 0; k < v.length; k += 3) perPlace[v[k]]++;', 'for (let t = start; t < end; t += headwayMinutes) departures.push(t);', 'r.trips += 1;']) {
      expect(isDepartureSum(line), line).toBe(false);
    }
  });

  it('every named tally still exists (a stale name would hide a new sum)', () => {
    for (const t of TALLIES) expect(files.find(f => f.rel === t.file)!.text.split('\n').some(l => l.includes(t.line)), t.file).toBe(true);
  });

  it(`hand-written departure sums outside ${MODULE} only shrink`, () => {
    const found: Record<string, number> = {};
    for (const f of files) {
      if (f.rel === MODULE) continue;
      const n = f.text.split('\n').filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line) && isDepartureSum(line) && !isTally(f.rel, line)).length;
      if (n) found[f.rel] = n;
    }
    expectOnlyShrinks('departureSums', found, { about: 'CIV-3616: lines outside shared/combinedService.ts that add up departures, trips or hourly counts by hand (a summing reduce or +=), per file. Moving a site onto a named combinedService function lowers its count; a new site fails.' });
  });
});

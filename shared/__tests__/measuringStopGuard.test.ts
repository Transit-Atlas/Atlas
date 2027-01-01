import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3513 (Ryan, 2026-11-30, picked 1: "one shared source for the measuring stop, plus a guard test"): the stretch, and so
// the stop, a route's figures are measured at comes from shared/measuringStop.ts. The pipeline chooses each stretch's
// reference stop and publishes it in stretchMeta; this fails if the map, the route card, Atlas Studio or the MCP reads a
// stretchMeta slot itself instead of asking measuringStop. (Map and route card hourly views had each picked their own stop;
// that's how Studio's hours came to be read at drop-off-only terminals while the map read the middle of the route.)
const root = join(__dirname, '../..');
const MODULE = 'shared/measuringStop.ts';
const DIRS = ['src', 'shared', 'mcp', 'scripts', 'api', 'local-api', 'workers'];
// Files that carry stretchMeta whole without reading a stop from it: the sections file packs and unpacks it, and the
// figure-diff audit compares every stretch's edge between two releases.
const CARRIERS = new Set(['shared/agencySections.ts', 'scripts/audit/diff-period-figures.ts']);

function sources(dir: string): string[] {
  const out: string[] = [];
  let names: string[];
  try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx|mts)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

const RULES: Array<{ what: string; pattern: RegExp; /** Checked in the pipeline too, which writes stretchMeta. */ pipeline?: true; /** The one file allowed it, where not measuringStop. */ home?: string }> = [
  { what: "a stretchMeta slot read directly (stretchMeta.main / .tails)", pattern: /stretchMeta\s*\)?\s*\??\.\s*(main|tails)\b/ },
  { what: 'stretchMeta taken into a variable to read its slots', pattern: /=\s*[\w.?]*\bstretchMeta\b\s*(as\b[^;=]*)?;?\s*$/ },
  // CIV-6986: one reader for the stop a row is read at.
  { what: "a row's stop read off its stretch (rowStretch(row).refStop)", pattern: /\browStretch\b[^;]*\?*\.refStop\b|\browStretch\b[^;]*\brefStop\??:/, pipeline: true },
  // CIV-6987: one count of a row's own trips in a part of the day (ownTripsInPeriod, shared/routeRuns.ts).
  { what: "a row's own trips in a period counted without ownTripsInPeriod", pattern: /\b(departuresInPeriodClockHours|ownDeparturesIn)\(\[?\{ departuresByHour: [^}]*ownDeparturesByHour \?\?/, home: 'shared/routeRuns.ts' },
];

const offending = (text: string, pattern: RegExp) => text.split('\n')
  .map((line, i) => ({ line, n: i + 1 }))
  .filter(({ line }) => !/^\s*(\/\/|\*|\/\*)/.test(line) && pattern.test(line));

describe('measuring stop guard (CIV-3513)', () => {
  const read = (dirs: string[]) => dirs.flatMap(d => sources(join(root, d))).map(p => ({ rel: relative(root, p), text: readFileSync(p, 'utf8') }));
  const files = read(DIRS), pipeline = read(['pipeline']);

  it('reads real source files', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.some(f => f.rel === MODULE)).toBe(true);
  });

  for (const { what, pattern, pipeline: inPipeline, home = MODULE } of RULES) {
    it(`no ${what} outside ${home}`, () => {
      const hits = [...files, ...(inPipeline ? pipeline : [])]
        .filter(f => f.rel !== home && !CARRIERS.has(f.rel))
        .flatMap(f => offending(f.text, pattern).map(({ line, n }) => `${f.rel}:${n}: ${line.trim()}`));
      expect(hits).toEqual([]);
    });
  }

  it('catches the reads measuringStop replaced', () => {
    const copies = [
      "  const trips = branches.find(branch => branch.stretchMeta?.main?.departuresByHour)?.stretchMeta?.main?.departuresByHour?.[hour] ?? 0;",
      "  if (d.stretchRole === 'tail') return d.stretchMeta?.tails?.[d.stretchIndex ?? 0] ?? null;",
      "  const meta = f.stretchMeta;",
      "  const ref = (rowStretch(d) as { refStop?: string | null } | null)?.refStop;",
      "  const stop = rowStretch(d)?.refStop, buses = 0;",
      "  return departuresInPeriodClockHours([{ departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour ?? {} }], part);",
      "  const buses = ownDeparturesIn({ departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour } as ShapeProperties, period);",
      "    const meta = row.stretchMeta as { main?: StretchSlot | null } | undefined;",
    ];
    for (const copy of copies) expect(RULES.some(r => r.pattern.test(copy)), copy).toBe(true);
    expect(RULES.some(r => r.pattern.test("  rows: ReadonlyArray<{ stretchMeta?: { main?: StretchHours | null } | null }>,"))).toBe(false);
  });
});

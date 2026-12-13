import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks, stripComments } from '../../shared/__tests__/onlyShrinks';

// CIV-1814 (copies sweep, 2026-11-28): shared values that were hand-typed in code no other guard scans. Each rule names
// the one source to import; comments don't count (issue numbers such as #1440 are fine there).
const tracked = execSync('git ls-files src shared pipeline mcp scripts local-api workers', { encoding: 'utf8' })
  .split('\n').filter(f => /\.(ts|tsx|mts)$/.test(f) && !/__tests__\/|\.test\.|\.spec\.|\.d\.ts$/.test(f));
const sources = tracked.map(f => [f, stripComments(readFileSync(f, 'utf8')).split('\n')] as const);

const RULES: Array<{ name: string; source: string; pattern: RegExp; slip: string; allowed: string[] }> = [
  { name: 'minutes in a day', source: 'MINUTES_PER_DAY (shared/rules/periods.ts)', pattern: /\b1440\b|\b24 \* 60\b(?! \* 60)/, slip: 'if (t >= 24 * 60) {', allowed: ['shared/rules/periods.ts'] },
  { name: 'the route list\'s no-service marker', source: 'HEADWAY_NO_SERVICE_FROM (shared/rules/limits.ts)', pattern: /(?:[<>]=?|\?\?)\s*999\b/, slip: 'if (headway < 999) {',
    // A share image's sort rank for a route with no headway (last), not the marker.
    allowed: ['shared/rules/limits.ts', 'shared/shareImage.ts'] },
  { name: 'a diagnostics page path', source: 'DIAGNOSTICS_*_PATH (shared/internalPages.ts)', pattern: /['"`]\/dev\/diagnostics\//, slip: '<Route path="/dev/diagnostics/performance" />', allowed: ['shared/internalPages.ts'] },
  { name: 'an agency, area or region page path', source: 'AGENCY_/AREA_/REGION_PATH_PREFIX (shared/rules/paths.ts)', pattern: /['"`]\/(agency|area|region)\/:slug/, slip: "['/agency/:slug']", allowed: [] },
];

describe('no hand-typed copies of shared values (CIV-1814)', () => {
  for (const rule of RULES) {
    it(`no ${rule.name} typed by hand (use ${rule.source})`, () => {
      expect(rule.pattern.test(rule.slip)).toBe(true);
      const found = sources.filter(([f]) => !rule.allowed.includes(f))
        .flatMap(([f, lines]) => lines.flatMap((line, i) => rule.pattern.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 120)}`] : []));
      expect(found).toEqual([]);
    });
  }
});

// CIV-3616 (refactor Phase 0, CIV-3534 §3): the frequency numbers that are typed by hand at several sites, each with a
// different meaning by site today (0.75 and 1.5 ratios, 8 and 3 departure minimums, 90 and 900 windows), so they can't be
// one import yet. Counted per file in frequency code (files that mention headways or departures); the counts may only
// shrink as Phase 1 moves each identical site onto its named constant. A definition (`const NAME = 3`) is not a copy.
const FREQUENCY_FILE = /headway|departure/i;
// Text in quotes or backticks, an escaped character counting as one: each step has one way to match (a backslash only
// starts an escape), so a long line can't make it backtrack (code scanning js/redos, CIV-3662).
const QUOTED_TEXT = /(["'])(?:\\.|(?!\1)[^\\\n])*\1/g;
const TEMPLATE_TEXT = /`(?:\\.|[^`\\])*`/g;
const DEFINITION = /\bconst\s+[A-Z][A-Z0-9_]*\s*(?::\s*\w+\s*)?=\s*[\d.]+\s*;?\s*$/;
// CIV-3743: lines that hold one of these numbers but aren't about frequency: line and stroke widths, dash patterns, a
// rotation or tilt, bit shifts, latitude/longitude bounds and chart tick lists. A frequency rule never reads like these.
const NOT_FREQUENCY = /stroke|[wW]idth|WIDTH|dasharray|rotate|TILT|>>|\blat\b|\b180\b|Ticks\b/;
const MINIMUM_CONTEXT = /length|departure|trips?\b|count|gaps|times|\bn\b|MinDepartures|minDepartures/;
const FREQUENCY_VALUES: Array<{ value: string; pattern: RegExp; slip: string }> = [
  { value: '0.75', pattern: /(?<![\w.])0\.75(?![\d])/g, slip: 'if (share >= 0.75) {' },
  { value: '1.5', pattern: /(?<![\w.])1\.5(?![\d])/g, slip: 'gap > typical * 1.5' },
  { value: '90', pattern: /(?<![\w.])90(?![\w.])/g, slip: 'end - start <= 90' },
  { value: '900', pattern: /(?<![\w.])900(?![\w.])/g, slip: 'if (seconds > 900) {' },
  // 3 and 8 are everywhere (sizes, indexes); only a minimum on a list of departures, trips or gaps counts.
  { value: '3', pattern: /(?:[<>]=?\s*3(?![\w.])|(?<![\w.])3\s*[<>]=?|,\s*3\s*[,)])/g, slip: 'if (w.length < 3) return null;' },
  { value: '8', pattern: /(?:[<>]=?\s*8(?![\w.])|(?<![\w.])8\s*[<>]=?|,\s*8\s*[,)])/g, slip: 'departures.length >= 8' },
];

describe('hand-typed frequency numbers only shrink (CIV-3616)', () => {
  const frequencyFiles = tracked.filter(f => /^(src|shared|pipeline|local-api|workers)\//.test(f))
    .map(f => [f, stripComments(readFileSync(f, 'utf8'))] as const).filter(([, text]) => FREQUENCY_FILE.test(text));

  it('each pattern catches its slip', () => {
    for (const v of FREQUENCY_VALUES) expect(v.slip.match(v.pattern), v.value).not.toBeNull();
    expect('const HEADLINE_MIN_DEPARTURES = 3;').toMatch(DEFINITION);
    // CIV-3616: a log line's first three examples is not a minimum (pipeline/validation.ts, CIV-3620).
    expect('className="gap-1.5 mb-1.5"'.replace(QUOTED_TEXT, '""').match(FREQUENCY_VALUES.find(v => v.value === '1.5')!.pattern)).toBeNull();
    expect('i.examples.slice()'.match(FREQUENCY_VALUES.find(v => v.value === '3')!.pattern)).toBeNull();
    // CIV-3743: a line width or a latitude bound isn't a frequency; a gap rule still counts.
    expect(NOT_FREQUENCY.test("'line-dasharray': [2, 1.5],")).toBe(true);
    expect(NOT_FREQUENCY.test('let w = 180, s = 90, e = -180, n = -90;')).toBe(true);
    expect(NOT_FREQUENCY.test('gap > typical * 1.5')).toBe(false);
  });

  it('counts per value and file stay at or under the baseline', () => {
    const found: Record<string, number> = {};
    for (const [f, text] of frequencyFiles) {
      for (const raw of text.split('\n')) {
        if (DEFINITION.test(raw) || NOT_FREQUENCY.test(raw)) continue;
        // A list cut to its first few items (`.slice(0, 3)`, examples in a log line) is not a departure minimum.
        const line = raw.replace(/\.slice\([^)]*\)/g, '.slice()')
          // Text in quotes is not a number in code (class names such as "gap-1.5", CIV-3636).
          .replace(QUOTED_TEXT, '""').replace(TEMPLATE_TEXT, '``');
        for (const v of FREQUENCY_VALUES) {
          if ((v.value === '3' || v.value === '8') && !MINIMUM_CONTEXT.test(line)) continue;
          const n = line.match(v.pattern)?.length ?? 0;
          if (n) found[`${v.value} ${f}`] = (found[`${v.value} ${f}`] ?? 0) + n;
        }
      }
    }
    expect(frequencyFiles.length).toBeGreaterThan(100);
    expectOnlyShrinks('frequencyNumbers', found, { about: 'CIV-3616: hand-typed 0.75, 1.5, 3, 8, 90 and 900 in frequency code, per file. Phase 1 (CIV-3617) moves identical sites onto their named constant; sites that mean something different keep their count until renamed.' });
  });
});

// CIV-1814 sweep (2026-12-07): the Night Service and frequent-service grades and their default grades have one home each
// (NIGHT_GRADES and DEFAULT_NIGHT_GRADE in shared/nightService.ts, FREQUENT_GRADES and DEFAULT_FREQUENT_GRADE in
// shared/frequentService.ts). A list of the grades ([30, 60, 90], 15 | 30) or a night or frequent setting defaulted to 60
// or 15 typed anywhere else counts; today's copies (the frequent-service story's own thresholds) may only shrink.
const GRADE_SOURCES = ['shared/nightService.ts', 'shared/frequentService.ts'];
const GRADE_COPIES: Array<{ name: string; pattern: RegExp; context?: RegExp; slip: string }> = [
  { name: 'night grades', pattern: /\[\s*['"]?30['"]?\s*,\s*['"]?60['"]?\s*,\s*['"]?90['"]?\s*\]|(?<![\w.])['"]?30['"]?\s*\|\s*['"]?60['"]?\s*\|\s*['"]?90['"]?(?![\w.])/g, slip: 'const grades = [30, 60, 90];' },
  { name: 'frequent grades', pattern: /\[\s*['"]?15['"]?\s*,\s*['"]?30['"]?\s*\]|(?<![\w.|]\s?)['"]?15['"]?\s*\|\s*['"]?30['"]?(?![\w.]|\s*\|)/g, slip: 'frequency: 15 | 30;' },
  { name: 'night default grade', context: /night[\w.]*(frequency|grade)/i, pattern: /(?:\?\?|(?<![=!<>])=)\s*60(?![\w.])/g, slip: 'nightServiceFrequency = 60,' },
  { name: 'frequent default grade', context: /frequent[\w.]*frequency/i, pattern: /(?:\?\?|(?<![=!<>])=)\s*15(?![\w.])/g, slip: 'frequentLink.frequency ?? 15' },
];

describe('no hand-typed night or frequent-service grades (CIV-1814)', () => {
  it('each pattern catches its slip, and leaves comparisons and other lists alone', () => {
    for (const c of GRADE_COPIES) expect([c.name, (c.context?.test(c.slip) ?? true) && (c.slip.match(c.pattern)?.length ?? 0)]).toEqual([c.name, 1]);
    const night = GRADE_COPIES.find(c => c.name === 'night default grade')!;
    expect('if (nightFrequency <= 60) {'.match(night.pattern)).toBeNull();
    expect('const scale = [10, 15, 30];'.match(GRADE_COPIES.find(c => c.name === 'frequent grades')!.pattern)).toBeNull();
  });

  it('counts per grade and file stay at or under the baseline', () => {
    const found: Record<string, number> = {};
    for (const [f, lines] of sources) {
      if (GRADE_SOURCES.includes(f)) continue;
      for (const line of lines) for (const c of GRADE_COPIES) {
        if (c.context && !c.context.test(line)) continue;
        const n = line.match(c.pattern)?.length ?? 0;
        if (n) found[`${c.name} ${f}`] = (found[`${c.name} ${f}`] ?? 0) + n;
      }
    }
    expectOnlyShrinks('gradeCopies', found, { about: 'CIV-1814: night and frequent-service grade lists and default grades typed outside shared/nightService.ts and shared/frequentService.ts, per file. Import NIGHT_GRADES, FREQUENT_GRADES, DEFAULT_NIGHT_GRADE or DEFAULT_FREQUENT_GRADE instead.' });
  });
});

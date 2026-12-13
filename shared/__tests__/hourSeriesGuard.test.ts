import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3534 Phase 4, step 1 (P4-1): every hour chart reads a direction's hours only through its reading,
// directionReading(...).byHour (shared/routeCardDirectionReadings.ts), never by merging branch waits itself. The reading
// builds its series in shared/hourChartModel.ts (directionHourSeries, which uses sparklineHeadwayByHour and
// trunkSparklineByHour). This fails if any other file calls those helpers and so draws hours of its own.
const root = join(__dirname, '../..');
const DIRS = ['src', 'shared', 'mcp', 'scripts', 'api', 'local-api', 'workers'];
/** Each helper and the only files allowed to call it: where it is made, and the one reading path. */
const ALLOWED: Record<string, readonly string[]> = {
  sparklineHeadwayByHour: ['shared/hourChartModel.ts'],
  trunkSparklineByHour: ['shared/routeCardTrunk.ts', 'shared/hourChartModel.ts'],
  directionHourSeries: ['shared/hourChartModel.ts', 'shared/routeCardDirectionReadings.ts'],
};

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

describe('hour charts read a direction\'s hours only through its reading (CIV-3534 P4-1)', () => {
  const files = DIRS.flatMap(d => sources(join(root, d))).map(f => ({ rel: relative(root, f), text: readFileSync(f, 'utf8') }));

  for (const [helper, allowed] of Object.entries(ALLOWED)) {
    it(`only ${allowed.join(' and ')} call ${helper}`, () => {
      const callers = files.filter(f => new RegExp(`\\b${helper}\\(`).test(f.text)).map(f => f.rel).sort();
      expect(callers.filter(f => !allowed.includes(f))).toEqual([]);
    });
  }

  it('hourChartModel merges branch waits in two places only: the reading\'s own series and the no-rows fallback', () => {
    const model = files.find(f => f.rel === 'shared/hourChartModel.ts')!.text;
    expect(model.match(/\bsparklineHeadwayByHour\(/g)!.length - 1).toBe(2); // minus the definition
  });
});

import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks, stripComments } from '../../../shared/__tests__/onlyShrinks';

// CIV-3616 (refactor Phase 0, CIV-3534 §3): a route's published hourly waits, stretch reading and filter number are read for
// display through shared/routeReading.ts only, so every screen shows one figure. Today many readers take the fields
// themselves; each file's count is a baseline that can only shrink as Phase 2 moves readers onto the accessor (CIV-3534).
// The pipeline writes these fields and is not counted. Comments don't count.
const READING_FIELDS = /\b(headwayByHour|stretchMeta|routeFilterHeadway)\b/g;
// shared/measuringStop.ts is the one stretchMeta reader (CIV-3513, its own guard: measuringStopGuard).
const ACCESSORS = ['shared/routeReading.ts', 'shared/routeReadingFields.ts', 'shared/measuringStop.ts'];
// CIV-3742: where the fields are defined, not read. routeProperties.ts declares the row's type (headwayByHour, stretchMeta);
// routeHeadwayFilter.ts defines routeFilterHeadway, which routeReadingFields.ts re-exports as filterHeadway.
const DEFINITIONS = ['shared/routeProperties.ts', 'shared/routeHeadwayFilter.ts'];

const files = execSync('git ls-files src shared mcp scripts local-api workers api', { encoding: 'utf8' })
  .split('\n').filter(f => /\.(ts|tsx|mts)$/.test(f) && !/__tests__\/|\.test\.|\.spec\.|\.d\.ts$/.test(f));

describe('route readings go through routeReading.ts (CIV-3616)', () => {
  it('reads real source files', () => {
    expect(files.length).toBeGreaterThan(300);
    for (const a of ACCESSORS) expect(files).toContain(a);
  });

  it('direct reads of headwayByHour, stretchMeta and routeFilterHeadway outside the accessor only shrink', () => {
    const found: Record<string, number> = {};
    for (const f of files) {
      if (ACCESSORS.includes(f) || DEFINITIONS.includes(f)) continue;
      const n = stripComments(readFileSync(f, 'utf8')).match(READING_FIELDS)?.length ?? 0;
      if (n) found[f] = n;
    }
    expectOnlyShrinks('routeReadingFields', found, { about: 'CIV-3616: mentions of headwayByHour, stretchMeta and routeFilterHeadway outside shared/routeReading.ts and shared/routeReadingFields.ts, per file (pipeline writers not counted). Phase 2 (CIV-3534) moves each display reader onto routeReading.ts; a new reader fails.' });
  });
});

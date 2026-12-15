import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-3184 (Ryan, "1"): two boundaries that keep the repo's parts apart.
const tracked = (dir: string) => execSync(`git ls-files ${dir}`, { encoding: 'utf8' }).split('\n').filter(f => /\.(ts|tsx|mjs|js)$/.test(f));
const isTest = (f: string) => /__tests__\/|\.test\.|\.spec\./.test(f);

/**
 * The pipeline files that read the app's src/ on purpose (CIV-3189, manager's pick 3, 2026-11-28; reason reworded by CIV-3226/3227):
 * kept: moving the route-reading engine costs 2–3h for no user-visible or build benefit; revisit if a consumer must run without src/.
 * Never add to this list.
 */
const PIPELINE_READS_SRC: Record<string, string> = {
  'pipeline/feedCompare.ts': "src/utils/routeReading and the ShapeProperties type: Studio's comparison reads each route as its card does",
  'pipeline/historyV2.ts': "src/utils/effectiveHeadway and the ShapeProperties and TimePeriod types: History's low end is the route list's own",
};

/**
 * The shared/ files that read src/. None since CIV-3990 moved agencyName and colors into shared/ (2026-12-04). Never add to this list.
 */
const SHARED_READS_SRC: Record<string, string> = {
};

/**
 * CIV-5855 shrink-only baselines: the leaks that exist today in directions the guard
 * above does not cover yet. Each test below expects exactly its list, so a new leak
 * fails, and fixing a leak fails until its entry is removed here. Never add entries.
 */
const PIPELINE_IMPORTS_SCRIPTS_BASELINE = [
  'pipeline/build-history.ts -> ../scripts/build/build-history-agency-list.js',
  'pipeline/process-gtfs.ts -> ../scripts/lib/publishFlags.js',
  'pipeline/reprocess-derived-artifacts.ts -> ../scripts/lib/publishFlags.js',
];

const SCRIPTS_IMPORTS_SRC_BASELINE = [
  'scripts/audit/audit-card-text.ts -> ../../src/hooks/useIntervalStats',
  'scripts/audit/cardTextCheck.ts -> ../../src/hooks/useIntervalStats',
  'scripts/audit/headway-filter-audit-core.ts -> ../../src/hooks/useIntervalStats',
  'scripts/audit/readingParity.ts -> ../../src/hooks/useIntervalStats',
  'scripts/build-frequent-coverage-metros.ts -> ../src/data/frequentCoverageMetrosRule',
  'scripts/build/agencyPageSummary.ts -> ../../src/hooks/useAgencyData',
  'scripts/live/live-check.ts -> ../../src/context/LiveVehiclesMapOverlay',
  'scripts/live/live-check.ts -> ../../src/utils/liveDirection',
  'scripts/live/live-time-loss-report.ts -> ../../src/utils/segmentDelayView',
  'scripts/live/live-time-loss-report.ts -> ../../src/utils/timeLossReport',
  'scripts/ops/release-notes.ts -> ../../src/data/whatsNew',
  'scripts/ops/uptime-check.ts -> ../../src/lib/internalTest.ts',
];

const SRC_IMPORTS_MCP_BASELINE = [
  'src/apps/studio/Fleet.tsx -> ../../../mcp/nowClock',
  'src/pages/McpDocsPage.tsx -> ../../mcp/toolDefs',
  'src/pages/McpToolsPage.tsx -> ../../mcp/toolDefs',
  'src/pages/mcp/McpCalls.tsx -> ../../../mcp/toolDefs',
];

const MCP_IMPORTS_SRC_BASELINE = [
  'mcp/docsMethodsRender.ts -> ../src/pages/AboutDocsPage',
];

// Every relative import of a top-level dir (../<target>/...), as `file -> specifier`, sorted.
const crossLayerImports = (dir: string, target: string) => {
  const re = new RegExp(`(?:from\\s+|import\\s*\\(|import\\s+)['"]((?:\\.\\.\\/)+${target}\\/[^'"]+)['"]`, 'g');
  return tracked(dir).filter(f => !isTest(f))
    .flatMap(f => readFileSync(f, 'utf8').split('\n').map(line => ({ f, line })))
    .flatMap(({ f, line }) => [...line.matchAll(re)].map(m => `${f} -> ${m[1]}`))
    .sort();
};

describe('layer boundaries (CIV-3184)', () => {
  it('pipeline/ never imports from src/ (tests may, to check the app reads what the pipeline writes)', () => {
    const fromSrc = /(?:from\s+|import\s*\()\s*['"](?:\.\.\/)+src\//;
    const hits = tracked('pipeline').filter(f => !isTest(f) && !(f in PIPELINE_READS_SRC))
      .flatMap(f => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, n: i + 1, line })))
      .filter(({ line }) => fromSrc.test(line))
      .map(({ f, n, line }) => `${f}:${n}: ${line.trim()}`);
    expect(hits).toEqual([]);
  });

  it('the allowlisted pipeline files still need their exception (remove the entry once the import is gone)', () => {
    for (const f of Object.keys(PIPELINE_READS_SRC)) expect(readFileSync(f, 'utf8'), f).toMatch(/['"](?:\.\.\/)+src\//);
  });

  it('shared/ never imports from src/ outside its allowlist (tests may)', () => {
    const fromSrc = /(?:from\s+|import\s*\()\s*['"](?:\.\.\/)+src\//;
    const hits = tracked('shared').filter(f => !isTest(f) && !(f in SHARED_READS_SRC))
      .flatMap(f => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, n: i + 1, line })))
      .filter(({ line }) => fromSrc.test(line))
      .map(({ f, n, line }) => `${f}:${n}: ${line.trim()}`);
    expect(hits).toEqual([]);
    for (const f of Object.keys(SHARED_READS_SRC)) expect(readFileSync(f, 'utf8'), f).toMatch(fromSrc);
  });

  it('pipeline/ imports from scripts/ only at the CIV-5855 baseline (shrink-only; tests may)', () => {
    expect(crossLayerImports('pipeline', 'scripts')).toEqual(PIPELINE_IMPORTS_SCRIPTS_BASELINE);
  });

  it('scripts/ imports from src/ only at the CIV-5855 baseline (shrink-only; tests may)', () => {
    expect(crossLayerImports('scripts', 'src')).toEqual(SCRIPTS_IMPORTS_SRC_BASELINE);
  });

  it('src/ imports from mcp/ only at the CIV-5855 baseline (shrink-only; tests may)', () => {
    expect(crossLayerImports('src', 'mcp')).toEqual(SRC_IMPORTS_MCP_BASELINE);
  });

  it('mcp/ imports from src/ only at the CIV-5855 baseline (shrink-only; tests may)', () => {
    expect(crossLayerImports('mcp', 'src')).toEqual(MCP_IMPORTS_SRC_BASELINE);
  });

  it('no Studio code reaches the production build: every way in is a dev-only lazy import', () => {
    // Studio (src/apps/studio/) and its coverage page are dev-only (FEATURE_FLAGS.md): the app may reach them only through
    // `import.meta.env.DEV ? React.lazy(() => import(...)) : …`, which Vite drops from the production bundle.
    const entry = /['"][^'"]*(?:apps\/studio\/|\/StudioCoveragePage)['"]/;
    const outside = tracked('src').filter(f => !isTest(f) && !f.startsWith('src/apps/studio/') && f !== 'src/pages/StudioCoveragePage.tsx');
    const bad = outside.flatMap(f => readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, n: i + 1, line })))
      .filter(({ line }) => entry.test(line))
      .filter(({ line }) => !/import\.meta\.env\.DEV\s*\?\s*React\.lazy\(\s*\(\)\s*=>\s*import\(/.test(line))
      .map(({ f, n, line }) => `${f}:${n}: ${line.trim()}`);
    expect(bad).toEqual([]);
  });
});

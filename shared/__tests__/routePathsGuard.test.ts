import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stripComments } from './onlyShrinks';

// CIV-4895: every route path, link and server endpoint comes from shared/rules/paths.ts (and the page constants in
// shared/pagePaths.ts), so renaming an address is a one-line change. This fails on a path typed by hand in code under
// src, shared, api, workers or the MCP: a string, template or regex that starts one of Atlas's own route prefixes.
const FILES = execSync('git ls-files src shared api workers mcp', { encoding: 'utf8' })
  .split('\n')
  .filter(f => /\.(ts|tsx|mts|js|mjs)$/.test(f) && !/\.test\.|__tests__\/|__fixtures__\/|\.d\.ts$|\.generated\./.test(f))
  .filter(f => f !== 'shared/rules/paths.ts' && f !== 'shared/pagePaths.ts');

const PREFIXES = ['agency', 'agencies', 'area', 'region', 'apps', 'research', 'studio', 'internal', 'about', 'api', 'data',
  'live', 't', 'more', 'admin', 'health', 'mcp', 'privacy', 'terms', 'docs'];
/** A quote, a template's `}` or a regex's `^` right before `/<prefix>` followed by `/`, a quote, `?` or `#` (regex slashes escaped or not). */
const HAND_TYPED = new RegExp(`(['"\`}]|\\^\\\\)/?\\\\?/(${PREFIXES.join('|')})(\\\\?/|['"\`?#])`);

/** Bucket keys, not site addresses: the on-demand export's files (CIV-4895). Release folders use shared/rules/paths.ts (CIV-5026). */
const ALLOWED: Record<string, readonly string[]> = {
  'shared/onDemand/onDemandExport.ts': ['${base}/agencies/'],
  // CIV-5080: a file path (the MCP's folder), not the /mcp page.
  'mcp/goldenRun.mjs': ['${root}/mcp/'],
};

describe('route paths come from shared/rules/paths.ts (CIV-4895)', () => {
  it('reads the code it guards', () => {
    expect(FILES.length).toBeGreaterThan(500);
    expect(FILES).toContain('workers/atlas-mcp/src/index.ts');
    expect(FILES).toContain('src/main.tsx');
  });

  it('finds a hand-typed path in each form it guards', () => {
    for (const s of [`fetch('/api/geo')`, 'href="/agency/ttc"', '`${origin}/more/${ref}`', '/^\\/t\\/([^/]+)\\/mcp\\/?$/', "'/health'"]) {
      expect(HAND_TYPED.test(s), s).toBe(true);
    }
    for (const s of [`apiPath('geo')`, "'atlas/data-version.json'", "'/'", '`${a}/${b}`']) expect(HAND_TYPED.test(s), s).toBe(false);
  });

  it('no file types a route path by hand', () => {
    const offenders = FILES.flatMap(f => {
      const allowed = ALLOWED[f] ?? [];
      return stripComments(readFileSync(f, 'utf8')).split('\n')
        .filter(line => HAND_TYPED.test(allowed.reduce((l, a) => l.split(a).join(''), line)))
        .map(line => `${f}: ${line.trim().slice(0, 120)}`);
    });
    expect(offenders).toEqual([]);
  });
});

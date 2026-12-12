import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { expectOnlyShrinks, stripComments } from '../../shared/__tests__/onlyShrinks';

// CIV-3938 (refactor P11-b, CIV-3534): one meaning per exported function name across the repo. mcpFunctionTwins looks only
// inside the MCP; this looks at every exported function under src, shared, scripts, local-api, api, pipeline and workers
// (tests excluded; CIV-3939 added pipeline and workers). A
// name defined in a second file fails; renaming or merging one lowers its count (lock it in with SHRINK_BASELINES=1).
const FILES = execSync('git ls-files src shared mcp scripts local-api api pipeline workers', { encoding: 'utf8' })
  .split('\n').filter(f => /\.(ts|tsx|mts)$/.test(f) && !/\.test\.|__tests__\/|\.d\.ts$|\.generated\./.test(f));

describe('exported function names mean one thing across the repo (CIV-3938)', () => {
  it('reads the repo\'s source files', () => {
    expect(FILES.length).toBeGreaterThan(500);
    expect(FILES).toContain('mcp/atlasData.ts');
    expect(FILES).toContain('src/apps/studio/StudioRouteTable.tsx');
    expect(FILES).toContain('pipeline/tripSets.ts');
    expect(FILES).toContain('workers/gtfs-rt-archiver/src/v2.ts');
  });

  it('exported functions defined in more than one file only shrink', () => {
    const where = new Map<string, string[]>();
    for (const f of FILES) {
      for (const m of stripComments(readFileSync(f, 'utf8')).matchAll(/^export (?:async )?function\s+(\w+)|^export const (\w+)\s*=\s*(?:async\s*)?\(/gm)) {
        const name = m[1] ?? m[2];
        where.set(name, [...(where.get(name) ?? []), f]);
      }
    }
    const found = Object.fromEntries([...where].filter(([, fs]) => fs.length > 1).map(([name, fs]) => [name, fs.length]));
    expectOnlyShrinks('repoFunctionTwins', found, { about: 'CIV-3938: exported functions defined under the same name in more than one file under src, shared, scripts, local-api, api, pipeline and workers (count of files). Renaming one so its name says what it returns lowers a count; a new twin fails.' });
  });
});

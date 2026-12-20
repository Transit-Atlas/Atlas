import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-6162 (Ryan: "Then I wonder if there is any opportunity for more refactoring too"): a clock time in a time zone is read
// one way in the web app, through shared/liveAgencyConfig.ts's cached helpers (localDate, localHour, localMinute...), so a
// midnight or time zone fix lands everywhere. A second formatter with its own zone fails here until it uses them.
const root = join(__dirname, '../..');
// refreshSafetyStop runs under plain node before any install (refresh-feeds.yml) and imports nothing of Atlas's, so it keeps
// its own Toronto-day formatter.
const ALLOWED = new Set(['shared/liveAgencyConfig.ts', 'pipeline/refreshSafetyStop.ts']);
const PATTERN = /new Intl\.DateTimeFormat\(|\.toLocale(?:Time|Date)?String\([^)]*timeZone/g;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name === '__fixtures__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

describe('one agency clock in the web app, the MCP and the pipeline (CIV-6162)', () => {
  it('only the shared clock builds a time zone formatter', () => {
    const found: Record<string, number> = {};
    for (const file of ['src', 'shared', 'mcp', 'pipeline'].flatMap(d => sources(join(root, d)))) {
      const rel = relative(root, file);
      if (ALLOWED.has(rel)) continue;
      const n = readFileSync(file, 'utf8').match(PATTERN)?.length ?? 0;
      if (n) found[rel] = n;
    }
    expect(found).toEqual({});
  });
});

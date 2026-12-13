import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-3825 (Ryan, 2026-12-02, after CIV-3815: "Then should we not refactor that to only be a single list"): whether Live
// follows a route is decided in one place, liveFollowsRoute (shared/livePollingConfig.ts: polled and analysed routes and
// whole-feed agencies). getPolledRoute answers only "this route's polling settings"; used as a yes/no gate elsewhere it
// left out the analysed TTC routes (TTC 7 had vehicles but no live range, #2116). It stays inside livePollingConfig.ts;
// a file that truly needs a route's polling settings is added here with its reason.
const ALLOWED: Record<string, string> = {};

const root = join(__dirname, '../../..');
const DIRS = ['src', 'shared', 'local-api', 'api', 'workers', 'mcp', 'scripts'];
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const p = join(dir, name);
  if (name === 'node_modules' || name.startsWith('.')) return [];
  if (statSync(p).isDirectory()) return files(p);
  return /\.(ts|tsx|mts)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
});

describe('one list decides which routes Live follows (CIV-3825)', () => {
  it('no file outside livePollingConfig.ts calls getPolledRoute', () => {
    const callers = DIRS.flatMap(d => files(join(root, d)))
      .map(p => relative(root, p))
      .filter(p => p !== 'shared/livePollingConfig.ts' && !(p in ALLOWED))
      .filter(p => /\bgetPolledRoute\s*\(/.test(readFileSync(join(root, p), 'utf8')));
    expect(callers).toEqual([]);
  });
});

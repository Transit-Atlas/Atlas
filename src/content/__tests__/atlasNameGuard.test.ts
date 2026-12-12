import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * CIV-4707 (Ryan, 2026-11-18: "it is called Atlas, not Transit Atlas"; 2026-12-08, picked 2: browser tabs and link
 * previews too, no exception): no "Transit Atlas" in anything the site, the MCP or the share previews show. The address
 * transitatlas.fyi and the GitHub organisation are names of their own and don't match.
 */
const ROOT = resolve(__dirname, '../../..');
const DIRS = ['src', 'shared', 'mcp', 'workers', 'api'];
const FILES = ['index.html', 'public/404.html'];
const SKIP_DIRS = new Set(['__tests__', 'node_modules', 'data']);

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return SKIP_DIRS.has(name) ? [] : files(path);
    return /\.(tsx?|html|json)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('the name is Atlas (CIV-4707)', () => {
  it('no "Transit Atlas" in site, MCP or preview text', () => {
    const all = [...DIRS.flatMap(d => files(join(ROOT, d))), ...FILES.map(f => join(ROOT, f)).filter(existsSync)];
    const offenders = all.filter(f => /Transit Atlas/.test(readFileSync(f, 'utf8'))).map(f => relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});

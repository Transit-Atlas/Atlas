import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANALYTICS_EVENTS } from '../analyticsEvents';

// CIV-5693: reads src/ as text, so `vitest related` never finds it (listed in scripts/ops/guard-tests.txt).
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(entry => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' || entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [path] : [];
  });
}

const files = sourceFiles('src').map(path => ({ path, text: readFileSync(path, 'utf8') }));

describe('analytics event names (CIV-5693)', () => {
  it('every trackEvent name in src/ is in the shared list', () => {
    const listed = new Set<string>(ANALYTICS_EVENTS);
    const called = files.flatMap(({ path, text }) => [...text.matchAll(/trackEvent\(\s*['"`]([^'"`]+)['"`]/g)].map(m => `${path}: ${m[1]}`));
    expect(called.length).toBeGreaterThan(10);
    expect(called.filter(entry => !listed.has(entry.split(': ')[1]))).toEqual([]);
  });

  it('only src/lib/umami.ts calls umami.track', () => {
    const callers = files.filter(({ text }) => /umami\??\.track\s*\(|tracker\.track\s*\(/.test(text)).map(({ path }) => path);
    expect(callers).toEqual([join('src', 'lib', 'umami.ts')]);
  });

  it('search_submitted carries no search text', () => {
    const text = readFileSync('src/components/Interval/SidebarControls.tsx', 'utf8');
    const calls = [...text.matchAll(/trackEvent\('search_submitted', \{([\s\S]*?)\}\)/g)].map(m => m[1]);
    expect(calls.length).toBe(2);
    for (const body of calls) expect(body).not.toMatch(/query|term|text/i);
  });
});

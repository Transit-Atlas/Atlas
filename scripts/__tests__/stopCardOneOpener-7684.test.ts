import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7684 (Strategy): "in the page and the compare, only the shared function calls buildStopRoutes." The compare once chose
// stops, routes and platforms by itself, and missed three kinds of change. Atlas Studio's own list waits for CIV-7277 step 3.3.
describe('one function opens a stop card', () => {
  it('is the only caller of buildStopRoutes outside Atlas Studio and the tests', () => {
    const root = resolve(import.meta.dirname, '../..');
    const files = execFileSync('git', ['grep', '-l', '--untracked', '-E', 'buildStopRoutes(\\(|,| as | })', '--', 'src', 'shared', 'scripts', 'mcp'], { cwd: root, encoding: 'utf8' })
      .split('\n').filter(f => f && !f.includes('__tests__/') && !/\.test\.tsx?$/.test(f));
    expect(files.sort()).toEqual(['mcp/atlasData/stopsNear.ts', 'shared/stopCard.ts']);
  });
});

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-7684 (Strategy): "in the page and the compare, only the shared function calls buildStopRoutes." The compare once chose
// stops, routes and platforms by itself, and missed three kinds of change. Atlas Studio's own list waits for CIV-7277 step 3.3,
// and sharedStretchStops picks the stops for a route card's Shared stretch row, which opens no stop card.
describe('one function opens a stop card', () => {
  it('is the only caller of buildStopRoutes outside Atlas Studio and the tests', () => {
    const root = resolve(import.meta.dirname, '../..');
    const calls = execFileSync('git', ['grep', '--untracked', '-F', 'buildStopRoutes(', '--', 'src', 'shared', 'scripts', 'mcp'], { cwd: root, encoding: 'utf8' })
      .split('\n').filter(line => line && !line.includes('function buildStopRoutes(')).map(line => line.split(':')[0]);
    const files = [...new Set(calls)].filter(f => !f.includes('__tests__/') && !/\.test\.tsx?$/.test(f));
    expect(files.sort()).toEqual(['mcp/atlasData/stopsNear.ts', 'shared/sharedStretchStops.ts', 'shared/stopCard.ts']);
  });
});

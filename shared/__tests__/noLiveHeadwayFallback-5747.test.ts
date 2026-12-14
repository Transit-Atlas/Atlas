import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5747: Live's scheduled figure comes only from the route card for the part of the day it is
// (shared/liveScheduledHeadway.ts). The per-route scheduledHeadwayMin, its headways file and the pipeline's Live polling
// sidecar were read by nothing and gave a rush-hour-only route a figure from another part of the day; they stay gone.
const ROOT = join(__dirname, '../..');
const DIRS = ['shared', 'src', 'pipeline', 'scripts', 'workers', 'local-api', 'mcp', 'api'];
const sources = (dir: string): string[] => existsSync(dir) ? readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  if (n === 'node_modules' || n === '__tests__' || n.startsWith('.')) return [];
  return statSync(p).isDirectory() ? sources(p) : /\.(ts|tsx|mjs)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
}) : [];

describe('no Live headway fallback (CIV-5747)', () => {
  it('nothing names the removed field, file or sidecar', () => {
    const hits = DIRS.flatMap(d => sources(join(ROOT, d))).filter(f => /scheduledHeadwayMin|live-scheduled-headways|HEADWAY_FROM_SCHEDULE|livePollingSidecar|atlas\/live-polling\//.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
    expect(existsSync(join(ROOT, 'shared/data/live-scheduled-headways.json'))).toBe(false);
  });
});

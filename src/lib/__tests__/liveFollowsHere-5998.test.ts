// CIV-5998 (Atlas-Internal#1860): Spokane Route 1 had 9 buses and live gaps in its recordings, but its card and map never loaded
// the file they come from: app code asked about the public site, where Spokane's Live analysis doesn't show.
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const followsIn = async (mode: string) => {
  vi.resetModules();
  vi.stubEnv('VITE_ATLAS_MODE', mode);
  return (await import('../liveFollowsHere')).liveFollowsHere;
};
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe('Live follows a route in the build that asks (CIV-5998)', () => {
  it("follows a Mac-only agency's routes in the dev build, and nowhere else", async () => {
    expect((await followsIn('dev'))('spokane', '1')).toBe(true);
    for (const mode of ['preview', 'beta', 'public']) expect((await followsIn(mode))('spokane', '1'), mode).toBe(false);
  });
  it('answers the same in every build for an agency Live shows publicly', async () => {
    for (const mode of ['dev', 'public']) expect((await followsIn(mode))('ttc', '504'), mode).toBe(true);
  });
  it('app code asks through it, never the shared rule without a build', () => {
    const root = join(import.meta.dirname, '../../..');
    const direct = globSync('src/**/*.{ts,tsx}', { cwd: root }).filter(f => !/\.test\.tsx?$/.test(f) && f !== 'src/lib/liveFollowsHere.ts' && /\bliveFollowsRoute\b/.test(readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')));
    expect(direct).toEqual([]);
  });
});

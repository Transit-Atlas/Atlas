import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtTilesOf, uploadedIsAsBuilt } from '../uploadedTiles';

let dir: string, file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'uploaded-tiles-'));
  file = join(dir, 'atlas.pmtiles');
  writeFileSync(file, 'the built map');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

const answers = (...list: Array<() => Response>) => {
  const fetchImpl = vi.fn(async () => (list.length > 1 ? list.shift()! : list[0])());
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls: fetchImpl, waitMs: 0 };
};

describe('the uploaded map file against the built one (CIV-7818)', () => {
  it('reads the uploaded file once when it is the same', async () => {
    const a = answers(() => new Response('the built map'));
    expect(await uploadedIsAsBuilt('https://data.example/x', file, a)).toBe(true);
    expect(a.calls).toHaveBeenCalledTimes(1);
  });

  it('stops the release when one byte differs, or the file is cut short', async () => {
    await expect(uploadedIsAsBuilt('https://data.example/x', file, answers(() => new Response('the built mab')))).rejects.toThrow(/isn't the one that was built/);
    await expect(uploadedIsAsBuilt('https://data.example/x', file, answers(() => new Response('the built')))).rejects.toThrow(/isn't the one that was built/);
  });

  it('tries again after an error, and says false when it never gets the file, so the tiles are read as before', async () => {
    expect(await uploadedIsAsBuilt('https://data.example/x', file, answers(() => new Response('busy', { status: 503 }), () => new Response('the built map')))).toBe(true);
    const down = answers(() => new Response('busy', { status: 503 }));
    expect(await uploadedIsAsBuilt('https://data.example/x', file, down)).toBe(false);
    expect(down.calls).toHaveBeenCalledTimes(3);
  });

  it("uses only this release's built file", () => {
    expect(builtTilesOf('release-a', dir)).toBeNull();
    writeFileSync(join(dir, 'built-release.json'), JSON.stringify({ manifest: { releaseId: 'release-a' } }));
    expect(builtTilesOf('release-a', dir)).toBe(file);
    expect(builtTilesOf('release-b', dir)).toBeNull();
    expect(builtTilesOf(undefined, dir)).toBeNull();
  });
});

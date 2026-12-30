import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keptOnDisk, keptWorkingCopies } from '../releaseReadsOnDisk';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'release-reads-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const FILE = 'atlas/releases/release-abc1/agencies/made-up.json';

describe("the second release check reads the first one's copies (CIV-7818)", () => {
  it('reads an agency file from storage once, for both checks', async () => {
    const get = vi.fn(async (key: string) => `text of ${key}`);
    expect(await keptOnDisk(get, dir)(FILE)).toBe(`text of ${FILE}`);
    expect(await keptOnDisk(get, dir)(FILE)).toBe(`text of ${FILE}`);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('always asks storage for the pointer and any file outside a release', async () => {
    const get = vi.fn(async () => 'x');
    for (const key of ['atlas/release.json?v=1', 'atlas/release.json', 'atlas/made-up.json', 'atlas/releases/release-abc1/mcp/manifest.json', 'atlas/releases/release-abc1/agencies/../x.json']) {
      get.mockClear();
      await keptOnDisk(get, dir)(key);
      await keptOnDisk(get, dir)(key);
      expect(get, key).toHaveBeenCalledTimes(2);
    }
  });

  it("asks again for a file that wasn't there, and keeps each release's own", async () => {
    const get = vi.fn<(key: string) => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce('now up').mockResolvedValueOnce('another');
    const read = keptOnDisk(get, dir);
    expect(await read(FILE)).toBeNull();
    expect(await read(FILE)).toBe('now up');
    expect(await read(FILE.replace('abc1', 'abc2'))).toBe('another');
  });

  it('changes nothing for a run that names no folder', () => {
    const get = async () => null;
    expect(keptOnDisk(get, undefined)).toBe(get);
    expect(keptOnDisk(get, '')).toBe(get);
  });
});

describe("a dry run's second check reads the first one's working copies of hidden agencies (CIV-7901)", () => {
  it('reads each once, one that does not exist too', async () => {
    const get = vi.fn(async (key: string) => (key === 'atlas/made-up.json' ? 'here' : null));
    for (let check = 0; check < 2; check++) {
      expect(await keptWorkingCopies(get, dir)('atlas/made-up.json')).toBe('here');
      expect(await keptWorkingCopies(get, dir)('atlas/nowhere.json')).toBeNull();
    }
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('always asks storage for the pointer, and for everything when no folder is named', async () => {
    const get = vi.fn(async () => 'x');
    for (let check = 0; check < 2; check++) await keptWorkingCopies(get, dir)('atlas/release.json');
    expect(get).toHaveBeenCalledTimes(2);
    expect(keptWorkingCopies(get, '')).toBe(get);
  });
});

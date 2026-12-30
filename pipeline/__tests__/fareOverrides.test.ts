import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FARE_COPY_MS, FARE_OVERRIDES_KEY, fareCopyPlace, loadFareOverrides, manualBaseFareFor } from '../fareOverrides.js';

const quiet = () => {};
const reply = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });

describe('loadFareOverrides (#1367)', () => {
  it('reads through R2 when the run has keys, never the public domain', async () => {
    const keys: string[] = [];
    const overrides = await loadFareOverrides({
      hasR2Keys: true,
      r2Get: async key => { keys.push(key); return '{"ttc":{"adult":3.3}}'; },
      fetch: (async () => { throw new Error('public fetch must not be used'); }) as typeof fetch,
      log: quiet,
    });
    expect(keys).toEqual([FARE_OVERRIDES_KEY]);
    expect(overrides.ttc?.adult).toBe(3.3);
  });

  it('a missing file in R2 means no overrides', async () => {
    await expect(loadFareOverrides({ hasR2Keys: true, r2Get: async () => null, log: quiet })).resolves.toEqual({});
  });

  it('an R2 error fails the run instead of falling back to legacy fares', async () => {
    await expect(loadFareOverrides({ hasR2Keys: true, r2Get: async () => { throw new Error('ECONNRESET'); }, log: quiet }))
      .rejects.toThrow('ECONNRESET');
  });

  it('a corrupt file fails the run', async () => {
    await expect(loadFareOverrides({ hasR2Keys: true, r2Get: async () => '<html>Just a moment...</html>', log: quiet }))
      .rejects.toThrow(/not valid JSON/);
    await expect(loadFareOverrides({ hasR2Keys: true, r2Get: async () => '[]', log: quiet }))
      .rejects.toThrow(/not an object/);
  });

  describe('keyless dry run (public file)', () => {
    const base = { hasR2Keys: false, publicUrl: 'https://data.example', log: quiet };

    it('reads the public file', async () => {
      const overrides = await loadFareOverrides({ ...base, fetch: (async () => reply(200, '{"yrt":{"adult":4.25}}')) as typeof fetch });
      expect(overrides.yrt?.adult).toBe(4.25);
    });

    it('a 404 means no overrides', async () => {
      await expect(loadFareOverrides({ ...base, fetch: (async () => reply(404, 'nope')) as typeof fetch })).resolves.toEqual({});
    });

    it('a Cloudflare challenge fails the run and says who refused', async () => {
      const fetch = (async () => reply(403, 'Just a moment...', { server: 'cloudflare', 'cf-mitigated': 'challenge' })) as typeof globalThis.fetch;
      await expect(loadFareOverrides({ ...base, fetch })).rejects.toThrow(/HTTP 403 \(cloudflare cf-mitigated=challenge\)/);
    });

    it('a dropped connection fails the run', async () => {
      const fetch = (async () => { throw new TypeError('terminated'); }) as typeof globalThis.fetch;
      await expect(loadFareOverrides({ ...base, fetch })).rejects.toThrow('terminated');
    });
  });

  describe('the copy this Mac keeps between keyless runs (CIV-7913)', () => {
    let dir: string, copy: string, asked: number;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fare-copy-')); copy = join(dir, 'kept.json'); asked = 0; });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const load = (body: string, more: Parameters<typeof loadFareOverrides>[0] = {}, status = 200) => loadFareOverrides({
      hasR2Keys: false, publicUrl: 'https://data.example', log: quiet, copy, fetch: (async () => { asked++; return reply(status, body); }) as typeof fetch, ...more,
    });

    it('twenty runs in a row ask for the file once', async () => {
      for (let i = 0; i < 20; i++) expect((await load('{"yrt":{"adult":4.25}}')).yrt?.adult).toBe(4.25);
      expect(asked).toBe(1);
    });

    it('is read again once it is too old, or for another address', async () => {
      await load('{"yrt":{"adult":4.25}}');
      expect((await load('{"yrt":{"adult":5}}', { now: () => Date.now() + FARE_COPY_MS + 1000 })).yrt?.adult).toBe(5);
      expect((await load('{"yrt":{"adult":6}}', { publicUrl: 'https://other.example' })).yrt?.adult).toBe(6);
      expect(asked).toBe(3);
    });

    it('never keeps a refusal, a missing file or a broken one, and a broken copy is read past', async () => {
      await expect(load('Just a moment...', {}, 403)).rejects.toThrow(/HTTP 403/);
      await expect(load('<html>')).rejects.toThrow(/not valid JSON/);
      await load('nope', {}, 404);
      expect(existsSync(copy)).toBe(false);
      writeFileSync(copy, '{"from":"https://data.example/atlas/fa');
      expect((await load('{"yrt":{"adult":4.25}}')).yrt?.adult).toBe(4.25);
    });

    it('one just written counts as new, and one from the future (a clock set back) is read again', async () => {
      const at = Date.now();
      await load('{"yrt":{"adult":4.25}}');
      utimesSync(copy, (at + 0.7) / 1000, (at + 0.7) / 1000);
      await load('{"yrt":{"adult":5}}', { now: () => at });
      expect(asked).toBe(1);
      expect((await load('{"yrt":{"adult":5}}', { now: () => at - 60_000 })).yrt?.adult).toBe(5);
      expect(asked).toBe(2);
    });

    it('is kept on a Mac only, never in a cloud job', () => {
      expect(fareCopyPlace('darwin', {})).toContain('atlas-fare-overrides.json');
      expect(fareCopyPlace('darwin', { CI: 'true' })).toBeNull();
      expect(fareCopyPlace('linux', {})).toBeNull();
    });

    it('a run with R2 keys never uses it', async () => {
      await load('{"yrt":{"adult":4.25}}');
      const overrides = await load('', { hasR2Keys: true, r2Get: async () => '{"yrt":{"adult":9}}' });
      expect(overrides.yrt?.adult).toBe(9);
    });
  });

  it('refresh, process-gtfs and the rebuild path read overrides the same way (#1535)', () => {
    for (const file of ['pipeline/refresh.ts', 'pipeline/process-gtfs.ts', 'pipeline/reprocess-derived-artifacts.ts']) {
      const source = readFileSync(resolve(file), 'utf8');
      expect(source).not.toContain('/atlas/fare-overrides.json');
      expect(source).toContain('loadFareOverrides()');
      expect(source).toContain('manualBaseFareFor(');
    }
  });
});

describe('manualBaseFareFor (#1535)', () => {
  const overrides = { stm: { adult: 3.75 }, translink: { adult: 2.85 }, empty: {} };

  it('uses the override adult fare ahead of the legacy fare', () => {
    expect(manualBaseFareFor(overrides, 'stm', undefined)).toBe(3.75);
    expect(manualBaseFareFor(overrides, 'translink', 9)).toBe(2.85);
  });

  it('falls back to the legacy fare, then to no fare', () => {
    expect(manualBaseFareFor(overrides, 'ttc', 3.3)).toBe(3.3);
    expect(manualBaseFareFor(overrides, 'empty', 2)).toBe(2);
    expect(manualBaseFareFor(overrides, 'ttc', null)).toBeUndefined();
    expect(manualBaseFareFor({}, 'ttc')).toBeUndefined();
  });

  it('keeps a zero override (free agencies)', () => {
    expect(manualBaseFareFor({ free: { adult: 0 } }, 'free', 2)).toBe(0);
  });
});

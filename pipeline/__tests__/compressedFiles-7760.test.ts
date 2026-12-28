import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchHead } from '../../shared/fetchHead';
import { storedText } from '../../shared/storedText';

const puts: Array<{ key: string; body: string | Buffer; encoding?: string }> = [];
vi.mock('../r2.js', () => ({
  r2Put: async (key: string, body: string) => { puts.push({ key, body }); },
  r2PutBytes: async (key: string, body: Buffer, _type: string, o: { contentEncoding?: string }) => { puts.push({ key, body, encoding: o.contentEncoding }); },
  r2PutFile: async (key: string, file: string) => { puts.push({ key, body: file }); },
}));
const { compressed, putStoredJson, putStoredJsonFile } = await import('../compressedFiles');
const { unchangedSkipper } = await import('../unchangedUploads');
const { uploadedAsBuilt } = await import('../builtRelease');

const text = JSON.stringify({ name: 'Montréal', rows: Array.from({ length: 500 }, (_, i) => i % 7) });
const md5 = (b: string | Buffer) => createHash('md5').update(b).digest('hex');
const file = join(mkdtempSync(join(tmpdir(), 'stored-')), 'ttc.json');
writeFileSync(file, text);

beforeEach(() => { puts.length = 0; });
afterEach(() => vi.unstubAllEnvs());

describe('CIV-7760: files stored compressed', () => {
  it('stay plain while the switch is off', async () => {
    await putStoredJson('k', text);
    await putStoredJsonFile('f', file);
    expect(puts).toEqual([{ key: 'k', body: text }, { key: 'f', body: file }]);
  });

  it('go up as Brotli that reads back the same, and the same text always gives the same bytes', async () => {
    vi.stubEnv('ATLAS_STORE_COMPRESSED', '1');
    await putStoredJson('k', text);
    await putStoredJsonFile('f', file);
    for (const p of puts) {
      expect(p.encoding).toBe('br');
      expect((p.body as Buffer).length).toBeLessThan(text.length / 3);
      expect(storedText(p.body as Buffer, p.encoding)).toBe(text);
    }
    expect(md5(puts[0].body)).toBe(md5(puts[1].body));
  });

  it.each(['1', ''])('an unchanged file is left alone however it is stored, and a changed one is sent (switch %j)', async on => {
    vi.stubEnv('ATLAS_STORE_COMPRESSED', on);
    const at = (key: string, etag: string) => ({ key, etag, size: 1, lastModified: new Date() });
    const sent: string[] = [];
    const skip = unchangedSkipper({ listTopLevel: async () => [at('plain', md5(text)), at('br', md5(compressed(text))), at('old', md5('{}'))], put: async key => { sent.push(key); } });
    for (const key of ['plain', 'br', 'old', 'new']) await skip.put(key, text);
    expect(sent).toEqual(['old', 'new']);
  });

  it('a broken upload finds its compressed files already up; a file read by byte range must be plain', () => {
    const inR2 = { size: compressed(text).length, etag: md5(compressed(text)) };
    expect(uploadedAsBuilt(file, inR2, true)).toBe(true); // the switch is off again: still not sent twice
    expect(uploadedAsBuilt(file, inR2)).toBe(false);
    expect(uploadedAsBuilt(file, { ...inR2, etag: md5('other') }, true)).toBe(false);
    expect(uploadedAsBuilt(file, { size: Buffer.byteLength(text), etag: md5(text) }, true)).toBe(true);
  });

  it('the head of a compressed file is read from the whole file, a plain one by range', async () => {
    const asked: unknown[] = [];
    const get = (encoding?: string) => (async (_url: string, init?: RequestInit) => {
      const range = new Headers(init?.headers).get('Range');
      asked.push(range);
      return new Response(range && encoding ? 'cut bytes' : text, { status: range ? 206 : 200, headers: encoding ? { 'content-encoding': encoding } : {} });
    }) as typeof fetch;
    expect(await (await fetchHead('u', 1024, {}, get())).text()).toBe(text);
    expect(await (await fetchHead('u', 1024, {}, get('br'))).text()).toBe(text);
    expect(asked).toEqual(['bytes=0-1023', 'bytes=0-1023', null]);
    // The same cut bytes with no word of the encoding; some Brotli files start with the byte of "[".
    for (const cut of ['\u0001\ufffdx', '[\ufffdx']) {
      const silent = (async (_url: string, init?: RequestInit) => new Response(init?.headers ? cut : text)) as typeof fetch;
      expect(await (await fetchHead('u', 1024, {}, silent)).text()).toBe(text);
    }
  });
});

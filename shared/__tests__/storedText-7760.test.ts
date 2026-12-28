import { brotliCompressSync, gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { bucketGet, bucketText } from '../../workers/bucketReaders';
import { boundText, s3Text, storedText } from '../storedText';

const text = '{"name":"Montréal","rows":[1,2,3]}', plain = new TextEncoder().encode(text);
const stored = { plain: [plain, undefined], br: [brotliCompressSync(plain), 'br'], gzip: [gzipSync(plain), 'gzip'] } as const;
const exact = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('CIV-7760: a stored file reads the same, plain or compressed', () => {
  for (const [kind, [bytes, encoding]] of Object.entries(stored)) {
    it(`${kind}: through the S3 client and a Worker's binding`, async () => {
      const body = { transformToString: async () => new TextDecoder().decode(bytes), transformToByteArray: async () => bytes };
      expect(await s3Text({ ContentEncoding: encoding, Body: body })).toBe(text);
      const object = { body: exact(bytes), text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => exact(bytes), httpMetadata: { contentEncoding: encoding } };
      const bucket = { get: async (key: string) => (key === 'atlas/ttc.json' ? object : null) };
      expect(await boundText(object)).toBe(text);
      expect(await bucketText(bucket)('atlas/ttc.json')).toBe(text);
      expect(await (await bucketGet(bucket)('https://data.test/atlas/ttc.json')).text()).toBe(text);
      expect(await bucketText(bucket)('gone')).toBeNull();
    });
  }
  it('refuses a kind it cannot unpack, never passing on the raw bytes', () => {
    expect(() => storedText(plain, 'zstd')).toThrow(/zstd/);
  });
});

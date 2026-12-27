import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bucketGet } from '../workers/bucketReaders';
import { isPackFile, packFiles, splitPaths, urlReader } from '../shared/mcpSplitStore';

/** CIV-6257, CIV-7529: the hosted MCP reads a packed file as one byte range of its pack, through the Workers' shared bucket reader. */
const BASE = 'https://data.transitatlas.fyi/atlas/releases/r1/mcp';
const FILES: Array<[string, unknown]> = [
  [splitPaths.rows('stm', 'Weekday', '711'), { rows: [{ headsign: 'Parc-du-Mont-Royal / Montréal – Côté' }], names: {} }],
  [splitPaths.rows('stm', 'Weekday', 'id:30053'), { rows: [{ headsign: 'Québec' }], names: {} }],
  [splitPaths.rows('stm', 'Sunday', '711'), { rows: [], names: {} }],
];

function packedRelease() {
  const packed = packFiles(FILES.map(([p, v]) => [p, JSON.stringify(v)] as const), text => createHash('sha256').update(text).digest('hex').slice(0, 16));
  const stored = new Map<string, string>([...packed, ['manifest.json', JSON.stringify({ releaseId: 'r1', builtAt: 'x', agencies: ['stm'], packs: true })]]);
  const ranged: string[] = [];
  const bucket = {
    get: async (key: string, options?: { range?: { offset: number; length: number } }) => {
      const text = stored.get(key.replace('atlas/releases/r1/mcp/', ''));
      if (text === undefined) return null;
      if (!options?.range) return { body: text };
      ranged.push(key);
      const { offset, length } = options.range;
      return { body: new TextEncoder().encode(text).slice(offset, offset + length) };
    },
  };
  return { packed, ranged, read: urlReader(BASE, undefined, bucketGet(bucket)) };
}

describe('a packed file read from the bucket', () => {
  it('comes back as it was packed, accents included, from a range of its pack', async () => {
    const { packed, ranged, read } = packedRelease();
    for (const [path, value] of FILES) {
      expect(packed.some(([p]) => p === path)).toBe(false);
      expect(await read(path)).toEqual(value);
    }
    expect(ranged).toHaveLength(FILES.length);
    expect(ranged.every(isPackFile)).toBe(true);
  });
  it('is missing, not an error, when its pack does not hold it', async () => {
    expect(await packedRelease().read(splitPaths.rows('stm', 'Weekday', '999'))).toBeNull();
  });
});

import { brotliCompressSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cloudLiveFiles } from '../liveFiles';
import { STUDIO_LIVE_POINTER, nextStudioLivePointer, packStudioFiles, studioFilePlaces, type StudioLivePointer } from '../../scripts/studioLiveRun';
import { bucketText } from '../../workers/bucketReaders';

/** Made-up files, one with letters that take more than one byte. */
const FILES: Array<[string, string]> = [['kingston-1-segments.json', '{"name":"Montréal–Québec"}'], ['kingston-1-gaps.json', '{"a":1}'], ['kingston-1-trips.json', '[]'], ['kingston-agency.json', '{"routes":["1"]}']];

/** A Worker's bucket holding one run, joined or not, and the reads made of it. */
function bucket(joined: boolean, { br = false, max }: { br?: boolean; max?: number } = {}) {
  const objects = new Map<string, Buffer>();
  const entry: Omit<StudioLivePointer['agencies'][string], 'run' | 'builtAt'> = { files: FILES.map(([n]) => n), thisWeekGoodDays: 7, lastWeekGoodDays: 7 };
  const stored = (t: string) => (br ? brotliCompressSync(Buffer.from(t)) : Buffer.from(t));
  if (joined) entry.packs = [...packStudioFiles(FILES.map(([, t]) => ({ body: stored(t), br })), max)].map(({ pack, body }) => { objects.set(`studio-live/runs/9/kingston/${pack.file}`, body); return pack; });
  else for (const [n, t] of FILES) objects.set(`studio-live/runs/9/kingston/${n}`, Buffer.from(t));
  objects.set(STUDIO_LIVE_POINTER, Buffer.from(JSON.stringify(nextStudioLivePointer(null, '9', '2026-12-29T10:00:00Z', { kingston: entry }))));
  const reads: Array<{ key: string; bytes: number }> = [];
  const get = async (key: string, options?: { range: { offset: number; length: number } }) => {
    const all = objects.get(key);
    if (!all) return null;
    const got = options ? all.subarray(options.range.offset, options.range.offset + options.range.length) : all;
    reads.push({ key, bytes: got.length });
    return { text: async () => got.toString('utf8'), arrayBuffer: async () => new Uint8Array(got).buffer };
  };
  return { objects, reads, files: cloudLiveFiles(bucketText({ get })) };
}

describe("Studio's Live files, joined (CIV-7705)", () => {
  it.each([['plain', {}], ['compressed', { br: true }], ['split over several objects', { max: 30 }]])('every file name gives the same text as before: %s', async (_, how) => {
    const before = bucket(false), after = bucket(true, how);
    expect(await after.files.list()).toEqual(await before.files.list());
    for (const [name, text] of FILES) {
      expect(await after.files.read(name)).toBe(text);
      expect(await before.files.read(name)).toBe(text);
      expect(await after.files.stamp(name)).toBe(await before.files.stamp(name));
    }
    expect(await after.files.read('kingston-2-segments.json')).toBeNull();
  });

  it('opens only the one file asked for, and once', async () => {
    const b = bucket(true);
    await b.files.read('kingston-1-gaps.json');
    await b.files.read('kingston-1-gaps.json');
    expect(b.reads.filter(r => r.key !== STUDIO_LIVE_POINTER)).toEqual([{ key: 'studio-live/runs/9/kingston/pack-1.bin', bytes: 7 }]);
    expect(b.objects.size).toBe(2);
  });

  it('answers nothing, never another file, when an object is cut short', async () => {
    const b = bucket(true), key = 'studio-live/runs/9/kingston/pack-1.bin';
    b.objects.set(key, b.objects.get(key)!.subarray(0, 40));
    expect(await b.files.read('kingston-agency.json')).toBeNull();
  });

  it('refuses a pointer whose joined files and names differ in number', () => {
    expect(() => studioFilePlaces({ files: ['a.json', 'b.json'], packs: [{ file: 'pack-1.bin', ends: [3] }] })).toThrow(/names 2 files/);
  });
});
